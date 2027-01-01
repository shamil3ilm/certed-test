import 'server-only'
import { fetchUpTo } from '@/lib/data/paginate'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { escapeOrIlike } from '@/lib/text/ilike'
import type { Attachment } from '@/lib/documents/preview'
import { assertMutated } from './mutation'

/**
 * Table access for `announcements`. RLS client throughout - a tutor may post to
 * a class they teach under policy, so nothing here needs the service role.
 *
 * An announcement is either class-scoped (`class_id` set) or academy-wide
 * (`class_id` null), and every reader wants both. `.or()` across that pair is
 * avoided because the mock query builder doesn't support it, so each read
 * returns the two sources SEPARATELY and the domain merges them - which also
 * keeps both queries bounded and index-friendly instead of scanning the table.
 */

export type AnnouncementRow = {
  id: string
  class_id: string | null
  title: string
  message: string
  attachments: Attachment[]
  publish_at: string | null
  expires_at: string | null
  author_id: string | null
  status: 'active' | 'archived'
  created_at: string
  /** When the class was told this post is live (0124). Absent on rows read before the column. */
  live_notified_at?: string | null
}

type AnnouncementInsert = {
  class_id: string | null
  title: string
  message: string
  attachments: Attachment[]
  publish_at: string | null
  expires_at: string | null
  author_id: string | null
  status: AnnouncementRow['status']
  live_notified_at?: string | null
}

type AnnouncementPatch = Partial<
  Pick<
    AnnouncementRow,
    'title' | 'message' | 'status' | 'attachments' | 'publish_at' | 'expires_at' | 'live_notified_at'
  >
>

/** Newest row from each source (the given classes, and academy-wide), one each. */
export async function selectNewestForClasses(
  classIds: string[],
): Promise<{ classRows: AnnouncementRow[]; globalRows: AnnouncementRow[] }> {
  const supabase = await createClient()
  const global = supabase
    .from('announcements')
    .select('*')
    .eq('status', 'active')
    .is('class_id', null)
    .order('created_at', { ascending: false })
    .limit(1)
  const forClasses = supabase
    .from('announcements')
    .select('*')
    .eq('status', 'active')
    .in('class_id', classIds)
    .order('created_at', { ascending: false })
    .limit(1)
  const [classRes, globalRes] = await Promise.all([forClasses, global])
  if (classRes.error) throw new Error(`announcements.getLatestForClasses: ${classRes.error.message}`)
  if (globalRes.error) throw new Error(`announcements.getLatestForClasses: ${globalRes.error.message}`)
  return {
    classRows: (classRes.data ?? []) as AnnouncementRow[],
    globalRows: (globalRes.data ?? []) as AnnouncementRow[],
  }
}

type ClassPageSources = {
  classRows: AnnouncementRow[]
  globalRows: AnnouncementRow[]
  classCount: number
  globalCount: number
}

/**
 * Both sources for one page of a class Stream, plus an exact count of each.
 *
 * `limit` is deliberately `page * pageSize` rather than `pageSize`: the two
 * sources interleave by date in a way neither query can know about, so each has
 * to offer everything up to the end of the requested page for the domain's
 * merge to land on the right slice. Counts come from separate `head:true`
 * queries, which transfer no rows.
 */
export async function selectClassPageSources(
  classId: string,
  opts: { limit: number; status: AnnouncementRow['status']; search?: string },
): Promise<ClassPageSources> {
  const supabase = await createClient()
  const search = opts.search?.trim()
  const searchClause = search ? `title.ilike.%${escapeOrIlike(search)}%,message.ilike.%${escapeOrIlike(search)}%` : null

  /**
   * A FRESH query each call, which is what fetchUpTo requires: a supabase query builder is
   * a thenable that executes once, so re-ranging and re-awaiting one builder would replay a
   * spent request rather than fetch the next chunk.
   */
  const source = (scope: 'class' | 'global') => {
    let q = supabase.from('announcements').select('*').eq('status', opts.status)
    q = scope === 'class' ? q.eq('class_id', classId) : q.is('class_id', null)
    if (searchClause) q = q.or(searchClause)
    return q.order('created_at', { ascending: false }).order('id', { ascending: true })
  }
  const counter = (scope: 'class' | 'global') => {
    let q = supabase.from('announcements').select('id', { count: 'exact', head: true }).eq('status', opts.status)
    q = scope === 'class' ? q.eq('class_id', classId) : q.is('class_id', null)
    if (searchClause) q = q.or(searchClause)
    return q
  }

  // `.limit(n)` cannot express this once n passes the PostgREST row cap: the response is
  // capped regardless, so each source returned 1000 rows while the merge believed it held
  // `page * pageSize`. Correct to roughly page 50 and silently wrong after. fetchUpTo pages
  // in chunks, so the depth the merge relies on is real.
  const [classRows, globalRows, classCountRes, globalCountRes] = await Promise.all([
    fetchUpTo<AnnouncementRow>(
      (from, to) => source('class').range(from, to),
      opts.limit,
      'announcements.listForClassPage',
    ),
    fetchUpTo<AnnouncementRow>(
      (from, to) => source('global').range(from, to),
      opts.limit,
      'announcements.listForClassPage',
    ),
    counter('class'),
    counter('global'),
  ])
  if (classCountRes.error) throw new Error(`announcements.listForClassPage: ${classCountRes.error.message}`)
  if (globalCountRes.error) throw new Error(`announcements.listForClassPage: ${globalCountRes.error.message}`)

  return {
    classRows,
    globalRows,
    classCount: classCountRes.count ?? 0,
    globalCount: globalCountRes.count ?? 0,
  }
}

/** One announcement, or null. One the caller may not see reads the same as a missing
 *  row - both render the not-found page. A failed read throws: RLS filtering returns no
 *  row, not an error, so an error is an outage rather than a missing announcement. */
export async function selectAnnouncementById(id: string): Promise<AnnouncementRow | null> {
  const supabase = await createClient()
  const { data, error } = await supabase.from('announcements').select('*').eq('id', id).maybeSingle()
  if (error) throw new Error(`announcements.selectAnnouncementById: ${error.message}`)
  return (data as AnnouncementRow) ?? null
}

export async function insertAnnouncement(row: AnnouncementInsert): Promise<AnnouncementRow> {
  const supabase = await createClient()
  const { data, error } = await supabase.from('announcements').insert(row).select('*').single()
  if (error) throw new Error(`announcements.create: ${error.message}`)
  return data as AnnouncementRow
}

export async function updateAnnouncement(id: string, patch: AnnouncementPatch): Promise<void> {
  const supabase = await createClient()
  const result = await supabase.from('announcements').update(patch).eq('id', id).select('id')
  assertMutated(result, 'announcements.update', 'Announcement not found.')
}

/** Service-role class lookup for comment authorization: assertCanComment has to
 *  tell "no such post" (NotFoundError) from "not your class" (PermissionError),
 *  which an RLS read can't - it returns empty for both. `class_id` is null for an
 *  academy-wide announcement. Mirrors selectMeetLinkClassIdAsService. */
export async function selectAnnouncementClassIdAsService(id: string): Promise<{
  class_id: string | null
  status?: string
  publish_at?: string | null
  expires_at?: string | null
} | null> {
  const admin = createAdminClient()
  const { data, error } = await admin
    .from('announcements')
    .select('class_id, status, publish_at, expires_at')
    .eq('id', id)
    .maybeSingle()
  if (error) throw new Error(`announcements.selectClassId: ${error.message}`)
  return (
    (data as { class_id: string | null; status: string; publish_at: string | null; expires_at: string | null }) ?? null
  )
}
