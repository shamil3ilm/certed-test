import 'server-only'
import { refusalOf } from '@/lib/data/rpc-refusal'
import { toRange } from '@/lib/pagination'
import type { Profile } from '@/lib/auth/profile'
import { createAdminClient } from '@/lib/supabase/admin'
import { escapeOrIlike } from '@/lib/text/ilike'
import { fetchAllPaged } from '@/lib/data/paginate'

const PROFILE_COLUMNS = 'id, auth_user_id, email, full_name, role, status, class_level'
const PROFILE_COLUMNS_WITH_CREATED = `${PROFILE_COLUMNS}, created_at`

export type ProfileLiteRow = {
  id: string
  full_name: string | null
  email: string
  role: Profile['role']
  class_level?: string | null
}

/** `role` travels with the name because the staff pickers offer tutors and mentors in one
 *  list, and a name alone does not say which. */
type NamedProfileRow = { id: string; full_name: string | null; email: string; role: string | null }
type ProfilePage = { items: Profile[]; total: number }

export type ProfilePageOptions = {
  page: number
  pageSize: number
  /** Restrict to these profile ids, on top of the role filter. For a list whose membership
   *  is decided by another table (the mentee roster comes from `mentorships`) but whose
   *  ORDER and SEARCH belong to `profiles` - so the sort and the ilike stay in SQL instead
   *  of the caller fetching every member to sort them. An empty array matches nothing,
   *  which is the correct reading of "a resolved set that came back empty". */
  ids?: string[]
  search?: string
  status?: 'active' | 'pending' | 'disabled'
  sortBy?: 'name' | 'email' | 'created_at'
  sortOrder?: 'asc' | 'desc'
}

/** Admin-owned detail fields set when adding a user or editing them later. All
 *  optional - an omitted field is left untouched on upsert. */
type ProfileDetailFields = {
  country?: string | null
  phone?: string | null
  guardian_name?: string | null
  guardian_phone?: string | null
  joined_on?: string | null
  date_of_birth?: string | null
  qualifications?: string | null
  bio?: string | null
}

export type RevokeProfileOutcome = 'ok' | 'not_found' | 'last_admin'

export async function selectProfilesByFilter(filter: {
  role?: Profile['role'] | ReadonlyArray<Profile['role']>
  status?: 'active' | 'pending' | 'disabled'
}): Promise<Profile[]> {
  const admin = createAdminClient()
  // COMPLETE. This answers "every active student" / "everyone pending" for the dashboard
  // pickers, and a capped read there does not look like an error - the picker simply does
  // not offer a student, and the person using it concludes the student is not enrolled.
  // `created_at` is not unique (a seeded or bulk-imported cohort shares it to the second),
  // so `id` carries the tie-break that makes the offset walk a total order.
  return fetchAllPaged<Profile>((from, to) => {
    let query = admin
      .from('profiles')
      .select(PROFILE_COLUMNS_WITH_CREATED)
      .order('created_at', { ascending: false })
      .order('id', { ascending: true })
    if (Array.isArray(filter.role)) query = query.in('role', filter.role as string[])
    else if (filter.role) query = query.eq('role', filter.role)
    if (filter.status) query = query.eq('status', filter.status)
    return query.range(from, to)
  }, 'data.profiles.selectByFilter')
}

export async function selectProfilePage(
  role: Profile['role'] | ReadonlyArray<Profile['role']>,
  opts: ProfilePageOptions,
): Promise<ProfilePage> {
  const admin = createAdminClient()
  const { from, to } = toRange(opts.page, opts.pageSize)
  if (opts.ids?.length === 0) return { items: [], total: 0 }
  let query = admin.from('profiles').select(PROFILE_COLUMNS_WITH_CREATED, { count: 'exact' })
  query = Array.isArray(role) ? query.in('role', role as string[]) : query.eq('role', role)
  if (opts.ids) query = query.in('id', opts.ids)
  if (opts.status) query = query.eq('status', opts.status)

  const search = opts.search?.trim()
  if (search) {
    const needle = escapeOrIlike(search)
    query = query.or(`full_name.ilike.%${needle}%,email.ilike.%${needle}%`)
  }

  const sortBy = opts.sortBy ?? 'created_at'
  const sortOrder = opts.sortOrder ?? 'desc'
  const sortColMap = { name: 'full_name', email: 'email', created_at: 'created_at' }
  query = query.order(sortColMap[sortBy], { ascending: sortOrder === 'asc' })

  const { data, error, count } = await query.order('id', { ascending: true }).range(from, to)
  if (error) throw new Error(`data.profiles.selectPage: ${error.message}`)
  return { items: (data ?? []) as Profile[], total: count ?? 0 }
}

export async function countProfiles(filter: { role?: string | string[]; status?: string }): Promise<number> {
  const admin = createAdminClient()
  let query = admin.from('profiles').select('id', { count: 'exact', head: true })
  if (Array.isArray(filter.role)) query = query.in('role', filter.role)
  else if (filter.role) query = query.eq('role', filter.role)
  if (filter.status) query = query.eq('status', filter.status)
  const { count, error } = await query
  if (error) throw new Error(`data.profiles.count: ${error.message}`)
  return count ?? 0
}

export async function selectProfilesLiteByIds(ids: string[]): Promise<ProfileLiteRow[]> {
  if (ids.length === 0) return []
  const admin = createAdminClient()
  const { data, error } = await admin.from('profiles').select('id, full_name, email, role, class_level').in('id', ids)
  if (error) throw new Error(`profiles-directory.selectProfilesLiteByIds: ${error.message}`)
  return (data ?? []) as ProfileLiteRow[]
}

export async function selectProfileIdsBySearch(search: string, roles?: readonly string[]): Promise<string[]> {
  const needle = search.trim()
  if (!needle) return []
  const admin = createAdminClient()
  const escaped = escapeOrIlike(needle)
  // COMPLETE. The result is used as an `.in()` filter on another query, so a capped read
  // silently narrows THAT list too - the history page would drop rows for a matching actor
  // and show a shorter history rather than an error. A broad needle ("a") matches most of
  // the academy, so this is reachable, not theoretical.
  const rows = await fetchAllPaged<{ id: string }>((from, to) => {
    let query = admin
      .from('profiles')
      .select('id')
      .or(`full_name.ilike.%${escaped}%,email.ilike.%${escaped}%`)
      .order('id', { ascending: true })
    // Optional role clamp: callers that must not disclose the admin tier (e.g. the
    // history actor search reached by an override-granted, non-super viewer) restrict
    // the match so a search can't oracle an admin account's existence.
    if (roles) query = query.in('role', roles)
    return query.range(from, to)
  }, 'data.profiles.selectIdsBySearch')
  return rows.map((row) => row.id)
}

export async function selectProfileById(id: string): Promise<Profile | null> {
  const admin = createAdminClient()
  const { data, error } = await admin.from('profiles').select(PROFILE_COLUMNS).eq('id', id).maybeSingle()
  if (error) throw new Error(`profiles-directory.selectProfileById: ${error.message}`)
  return (data as Profile) ?? null
}

/** The lean auth Profile plus the richer person-detail fields, for the admin user
 *  detail page. Kept separate from Profile so the common auth path stays lean. */
export type ProfileDetails = Profile & {
  created_at: string
  country: string | null
  phone: string | null
  guardian_name: string | null
  guardian_phone: string | null
  date_of_birth: string | null
  joined_on: string | null
  qualifications: string | null
  bio: string | null
  setup_code_expires_at: string | null
}

// `setup_code_expires_at` is here so the detail page can say whether an invite is still live.
// The HASH is deliberately absent: it is an unsalted SHA-256 over an 8-character alphabet, so
// shipping it to a page would make an outstanding code guessable.
const PROFILE_DETAIL_COLUMNS = `${PROFILE_COLUMNS_WITH_CREATED}, country, phone, guardian_name, guardian_phone, date_of_birth, joined_on, qualifications, bio, setup_code_expires_at`

export async function selectProfileDetailsById(id: string): Promise<ProfileDetails | null> {
  const admin = createAdminClient()
  const { data, error } = await admin.from('profiles').select(PROFILE_DETAIL_COLUMNS).eq('id', id).maybeSingle()
  if (error) throw new Error(`profiles-directory.selectProfileDetailsById: ${error.message}`)
  return (data as ProfileDetails) ?? null
}

export async function selectProfileRole(id: string): Promise<Profile['role'] | null> {
  const admin = createAdminClient()
  const { data, error } = await admin.from('profiles').select('role').eq('id', id).maybeSingle()
  if (error) throw new Error(`data.profiles.selectRole: ${error.message}`)
  return (data as { role?: Profile['role'] } | null)?.role ?? null
}

/**
 * Every ACTIVE profile id, for a reconciliation sweep that must look at the whole roster.
 *
 * Paged rather than a bare select: `profiles` grows with the academy, and a bare read is
 * truncated at the PostgREST row cap without saying so - which for a sweep would silently
 * shrink the population it claims to have checked. `id` alone is a total order.
 */
export async function selectActiveProfileIds(): Promise<string[]> {
  const admin = createAdminClient()
  const rows = await fetchAllPaged<{ id: string }>(
    (from, to) =>
      admin.from('profiles').select('id').eq('status', 'active').order('id', { ascending: true }).range(from, to),
    'data.profiles.selectActiveProfileIds',
  )
  return rows.map((r) => r.id)
}

export async function selectActiveProfilesByRoles(
  roles: string[],
  opts?: { search?: string; limit?: number },
): Promise<NamedProfileRow[]> {
  const admin = createAdminClient()
  let query = admin.from('profiles').select('id, full_name, email, role').eq('status', 'active')
  query = roles.length === 1 ? query.eq('role', roles[0]) : query.in('role', roles)

  const search = opts?.search?.trim()
  if (search) {
    const needle = escapeOrIlike(search)
    if (needle) query = query.or(`full_name.ilike.%${needle}%,email.ilike.%${needle}%`)
  }

  query = query.order('full_name')
  if (opts?.limit != null) query = query.limit(opts.limit)
  const { data, error } = await query
  if (error) throw new Error(`profiles-directory.selectActiveProfilesByRoles: ${error.message}`)
  return (data ?? []) as NamedProfileRow[]
}

/**
 * Students a subject may be assigned to: everyone whose account is not REVOKED.
 *
 * Separate from selectActiveProfilesByRoles because the rule is different, and the difference
 * is the point. A picker of people to assign WORK to wants active accounts only. A picker of
 * students to set up SUBJECTS for must include `pending` ones, because that is the onboarding
 * case - the admin adds the person, then gives them their subjects, before they have ever
 * signed in. `addSubjectToStudent` encodes exactly that rule ("only a revoked account is
 * rejected"), so this read mirrors it rather than offering a list the service would refuse,
 * or hiding students the service would accept.
 */
export async function selectAssignableStudents(): Promise<NamedProfileRow[]> {
  const admin = createAdminClient()
  // Paged, because `profiles` grows with the academy and a bare select is truncated at the
  // PostgREST row cap without saying so - which here would be a picker quietly missing
  // students, with nothing on screen to suggest the list was cut. `id` is a total order.
  return (await fetchAllPaged<NamedProfileRow>(
    (from, to) =>
      admin
        .from('profiles')
        .select('id, full_name, email, role')
        .eq('role', 'student')
        .neq('status', 'disabled')
        .order('id', { ascending: true })
        .range(from, to),
    'data.profiles.selectAssignableStudents',
  )) as NamedProfileRow[]
}

export async function selectProfileByEmail(email: string): Promise<Profile | null> {
  const admin = createAdminClient()
  const { data, error } = await admin
    .from('profiles')
    .select(PROFILE_COLUMNS)
    .eq('email', email.trim().toLowerCase())
    .maybeSingle()
  if (error) throw new Error(`profiles-directory.selectProfileByEmail: ${error.message}`)
  return (data as Profile) ?? null
}

export type InvitedProfileInput = {
  email: string
  full_name: string | null
  role: Profile['role']
  class_level: string | null
  setup_code_hash: string
  setup_code_expires_at: string
} & Pick<ProfileDetailFields, 'country' | 'phone' | 'guardian_name' | 'guardian_phone' | 'joined_on'>

/**
 * Create a PENDING invite and its role persona, in one transaction (0112). An INSERT, never an
 * upsert: an email that already has a profile is refused, so a second admin adding the same
 * address cannot overwrite the first invite's role and setup code, and no account ever exists
 * without the persona that gives it access.
 */
export async function callCreateInvitedProfile(
  input: InvitedProfileInput,
): Promise<{ ok: true; profile: Profile } | { ok: false; reason: 'email_taken' }> {
  const admin = createAdminClient()
  const { data, error } = await admin.rpc('create_invited_profile', {
    p_email: input.email,
    p_full_name: input.full_name,
    p_role: input.role,
    p_class_level: input.class_level,
    p_country: input.country ?? null,
    p_phone: input.phone ?? null,
    p_guardian_name: input.guardian_name ?? null,
    p_guardian_phone: input.guardian_phone ?? null,
    p_joined_on: input.joined_on ?? null,
    p_setup_code_hash: input.setup_code_hash,
    p_setup_code_expires_at: input.setup_code_expires_at,
  })
  if (refusalOf(error, ['email_taken'] as const)) return { ok: false, reason: 'email_taken' }
  if (error) throw new Error(`data.profiles.createInvited: ${error.message}`)
  return { ok: true, profile: data as Profile }
}

export async function updateProfile(
  id: string,
  patch: {
    full_name?: string | null
    class_level?: string | null
    status?: string
    password?: string
    email?: string
  } & ProfileDetailFields,
): Promise<void> {
  const admin = createAdminClient()
  const { error } = await admin.from('profiles').update(patch).eq('id', id)
  if (error) throw new Error(`data.profiles.update: ${error.message}`)
}

export async function revokeProfileGuarded(id: string): Promise<RevokeProfileOutcome> {
  const admin = createAdminClient()
  const { data, error } = await admin.rpc('revoke_profile_guarded', { p_target: id })
  if (error) throw new Error(`data.profiles.revokeGuarded: ${error.message}`)
  return data as RevokeProfileOutcome
}

/** Delete a profile no login is bound to. Whether it was unregistered is decided by the delete
 *  itself, so an account that registers concurrently is left alone; returns whether a row went. */
export async function deleteUnregisteredProfile(id: string): Promise<boolean> {
  const admin = createAdminClient()
  const { data, error } = await admin.from('profiles').delete().eq('id', id).is('auth_user_id', null).select('id')
  if (error) throw new Error(`data.profiles.deleteUnregistered: ${error.message}`)
  return (data ?? []).length > 0
}
