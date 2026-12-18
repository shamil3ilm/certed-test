import Link from 'next/link'
import { getActorContext } from '@/lib/session/actor-context'
import { AuthShell } from '../../auth/AuthShell'
import { ResetPasswordForm } from './ResetPasswordForm'

/**
 * Landing page for the password-reset email link. The /auth/callback route has
 * already exchanged the recovery code for a session by the time we get here, so a
 * present userId means the link was valid; its absence means the link was never
 * used, is malformed, or has expired - show a clear "request a new one" instead
 * of a set-password form that would fail on updateUser.
 */
export default async function ResetPasswordPage() {
  const { userId, isRecoverySession } = await getActorContext()

  if (!userId) {
    return (
      <AuthShell title="Reset link invalid" subtitle="This password-reset link is invalid or has expired.">
        <Link href="/login/forgot" className="btn btn-primary w-full">
          Request a new link
        </Link>
      </AuthShell>
    )
  }

  if (!isRecoverySession) {
    return (
      <AuthShell
        title="Use a recovery link"
        subtitle="To change your password while signed in, confirm your current password in Settings."
      >
        <div className="space-y-2">
          <Link href="/settings" className="btn btn-primary w-full">
            Go to settings
          </Link>
          <Link href="/login/forgot" className="btn btn-soft w-full">
            Request a reset link
          </Link>
        </div>
      </AuthShell>
    )
  }

  return (
    <AuthShell title="Set a new password" subtitle="Choose a new password for your account.">
      <ResetPasswordForm />
    </AuthShell>
  )
}
