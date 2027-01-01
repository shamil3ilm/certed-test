import Link from 'next/link'
import { notFound } from 'next/navigation'
import type { Profile } from '@/lib/auth/profile'
import { requireCapability } from '@/lib/auth/require-role'
import { getActorContext } from '@/lib/session/actor-context'
import { isUuid } from '@/lib/validation/id'
import { getProfileDetails, getProfileRole, listActiveProfilesByRoles } from '@/lib/services/users/directory'
import { loadStudentSubjects, loadTutorRoster } from '@/lib/services/page-data/user-detail'
import { canManageTarget } from '@/lib/services/users/admin-lifecycle'
import { loadPersonaFlags } from '@/lib/permission/personas'
import { listSubjects } from '@/lib/services/subjects'
import { listGuardians } from '@/lib/services/guardians'
import { AlertBanner, BackLink, Card, EmptyState } from '@/lib/ui'
import { DetailsCard } from './DetailsCard'
import { SubjectsPanel } from './SubjectsPanel'
import { GuardiansPanel } from './GuardiansPanel'
import { SetupCodePanel } from './SetupCodePanel'

/** The render clock, read outside the component so the page stays a pure render (the
 *  repo's other surfaces take `now` from a loader for the same reason). The invite panel
 *  needs it only to say whether an outstanding code has lapsed. */
function serverClockMs(): number {
  return Date.now()
}

export default async function UserDetailPage(props: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ error?: string }>
}) {
  const [{ id }, { error }] = await Promise.all([props.params, props.searchParams])
  const me = await requireCapability('manageUsers')
  if (!isUuid(id)) notFound()

  // Authorize on the target's ROLE before loading any of its personal data.
  // manageUsers opens the page, but the tier rule decides WHOSE record you may see: a
  // sub_admin may read tutor/mentor/student profiles (the tier they manage), never the
  // ADMIN tier (the same boundary revoke/edit enforce). Fetch the role alone first, so a
  // disallowed target's PII row is never read - treat it as absent.
  const role = await getProfileRole(id)
  if (!role || !(await canManageTarget(me, role))) notFound()

  const [profile, flags, actorCtx] = await Promise.all([getProfileDetails(id), loadPersonaFlags(id), getActorContext()])
  if (!profile) notFound()

  const canEditPermissions = actorCtx.capabilities.allowed.has('manageAdminTier') && id !== me.id
  const canManageClasses = actorCtx.capabilities.allowed.has('manageClasses')
  const isStudent = flags.isStudent || profile.role === 'student'
  const isTeacher =
    flags.isTutor || flags.isMentor || flags.hasMentorAuthority || profile.role === 'tutor' || profile.role === 'mentor'

  return (
    <main className="mx-auto max-w-3xl space-y-4 p-4 sm:p-6 lg:p-8">
      <BackLink href="/admin/users">Back to users</BackLink>
      {error && (
        <AlertBanner tone="warning">Couldn&apos;t complete that action - check the details and try again.</AlertBanner>
      )}

      <DetailsCard profile={profile} isStudent={isStudent} canEditPermissions={canEditPermissions} />

      {/* The UI half of the service guard: only pending unclaimed invites can reissue a setup code. */}
      {!profile.auth_user_id && profile.status === 'pending' && (
        <SetupCodePanel
          id={id}
          email={profile.email}
          fullName={profile.full_name}
          expiresAt={profile.setup_code_expires_at}
          now={serverClockMs()}
        />
      )}

      {isStudent && canManageClasses && <StudentSubjects studentId={id} />}
      {isStudent && <StudentGuardians studentId={id} actor={me} />}
      {isTeacher && <TutorRoster tutorId={id} canManageClasses={canManageClasses} />}
    </main>
  )
}

async function StudentGuardians({ studentId, actor }: { studentId: string; actor: Profile }) {
  const guardians = await listGuardians(actor, studentId)
  return <GuardiansPanel studentId={studentId} guardians={guardians} />
}

async function StudentSubjects({ studentId }: { studentId: string }) {
  const [subjects, tutors, subjectList] = await Promise.all([
    loadStudentSubjects(studentId),
    listActiveProfilesByRoles(['tutor', 'mentor']),
    listSubjects(),
  ])
  return (
    <SubjectsPanel
      studentId={studentId}
      subjects={subjects}
      // The picker offers tutors AND mentors, so it carries the role: assigning someone to
      // teach a subject attributes their sessions and their hours, which reach payslips, and
      // a name on its own does not say which kind of account is being chosen.
      tutors={tutors.map((t) => ({ id: t.id, name: t.full_name ?? t.email, role: t.role }))}
      subjectNames={subjectList.map((s) => s.name)}
    />
  )
}

async function TutorRoster({ tutorId, canManageClasses }: { tutorId: string; canManageClasses: boolean }) {
  const roster = await loadTutorRoster(tutorId)
  return (
    <Card className="p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Students &amp; subjects</h2>
          <p className="mt-0.5 text-xs text-slate-600">
            Assigned from each student&apos;s page. To change these, open the student and edit their subjects.
          </p>
        </div>
        {canManageClasses && (
          <Link href={`/admin/teaching-hours/person/${tutorId}`} className="btn btn-sm btn-soft">
            View hours worked
          </Link>
        )}
      </div>
      {roster.length === 0 ? (
        <EmptyState className="mt-3">Not assigned to any student yet.</EmptyState>
      ) : (
        <ul className="mt-3 divide-y divide-slate-100">
          {roster.map((r) => (
            <li key={r.classId} className="py-2 text-sm">
              <span className="font-medium text-slate-900">{r.studentName ?? 'Student'}</span>
              <span className="text-slate-600"> - {r.subjectName}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
