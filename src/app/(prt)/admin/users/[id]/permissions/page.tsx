import { notFound } from 'next/navigation'
import { requireCapability } from '@/lib/auth/require-role'
import { NotFoundError } from '@/lib/errors'
import { isUuid } from '@/lib/validation/id'
import { loadUserPermissionsView } from '@/lib/services/page-data/user-permissions'
import { BackLink, PageHeader, roleLabel } from '@/lib/ui'
import { PermissionsEditor } from './PermissionsEditor'

export default async function UserPermissionsPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params
  // manageAdminTier is the structural admin marker (a hard rule, never override-
  // granted), so only a genuine admin manages another user's permissions.
  const me = await requireCapability('manageAdminTier')
  if (!isUuid(params.id)) notFound()
  let view
  try {
    view = await loadUserPermissionsView(me, params.id)
  } catch (error) {
    if (error instanceof NotFoundError) notFound()
    throw error
  }
  const { target, rows, scopedMentorCount } = view

  return (
    <main className="mx-auto max-w-3xl p-4 sm:p-6 lg:p-8">
      <BackLink href={`/admin/users/${params.id}`}>Back to user record</BackLink>
      <PageHeader
        title={`Global permissions - ${target.name}`}
        description={`${roleLabel(target.role)} identity - their active GLOBAL personas set the defaults; grant or revoke individual GLOBAL capabilities below. Changes take effect on their next request.`}
      />

      {scopedMentorCount > 0 && (
        <p className="mt-4 rounded-2xl border border-secondary/40 bg-secondary/10 p-4 text-sm text-secondary-ink">
          This user also mentors {scopedMentorCount} student{scopedMentorCount === 1 ? '' : 's'}. That access comes from
          their mentorship assignments, not from the global capabilities below, so it is not shown or changed here -
          manage it from the Users hub&apos;s Mentors tab.
        </p>
      )}

      {target.id === me.id ? (
        <p className="mt-6 rounded-2xl border border-warning-border bg-warning-surface p-4 text-sm text-warning-ink">
          You can&apos;t edit your own permissions here - ask another admin if a change to your own access is needed.
        </p>
      ) : (
        <div className="mt-6 space-y-4">
          {/* Overrides are refused for any account that is not active (0108), so say so up front
              and lock the controls instead of letting every change bounce back. */}
          {target.status !== 'active' && (
            <p className="rounded-2xl border border-warning-border bg-warning-surface p-4 text-sm text-warning-ink">
              This account is {target.status === 'pending' ? 'pending - it has not signed in yet' : 'revoked'}.
              Capability overrides apply to active accounts only, so these settings can be viewed but not changed until
              the account is active.
            </p>
          )}
          <PermissionsEditor profileId={target.id} rows={rows} locked={target.status !== 'active'} />
        </div>
      )}
    </main>
  )
}
