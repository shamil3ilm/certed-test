import 'server-only'
import type { Profile } from '@/lib/auth/profile'
import { passwordAvoidsEmail, type SelfProfileDetailsInput } from '@/lib/validation/user'
import { isMock } from '@/lib/mock/env'
import { RateLimitError, ValidationError } from '@/lib/errors'
import { rateLimitShared } from '@/lib/security/rate-limit-shared'
import { auditPrivilegedAction } from '@/lib/services/service-helpers'
import { updateOwnProfile as updateOwnProfileRow, updateProfile } from '@/lib/data/profiles'
import {
  updateOwnAuthPassword,
  signOutOwnOtherSessions,
  updateAuthUserEmail,
  verifyOwnPassword,
} from '@/lib/data/auth-accounts'
import { logError } from '@/lib/observability/log'
import { notifyBestEffort } from '@/lib/services/notifications'
import { enqueuePendingEmails } from '@/lib/data/pending-emails'
import { escapeHtml } from '@/lib/email/resend'
import { getProfileByEmail } from './directory'

/** What a signed-in user may change about their OWN account. */

/** Self-service: the signed-in user edits their own name. The write goes through
 *  the request's client, so RLS scopes it to their own row. The patch type is
 *  deliberately narrowed to full_name only - class_level (grade) is admin-set, so
 *  the service can't be handed it even if a future caller forwarded it (the RLS
 *  own-row client would otherwise let a student rewrite their own class). */
export async function updateOwnProfile(
  actor: Pick<Profile, 'id'>,
  patch: { full_name?: string | null },
): Promise<void> {
  await updateOwnProfileRow(actor.id, patch)
  await auditPrivilegedAction(actor, 'profile.update', 'profile', actor.id)
}

/**
 * Self-service: the person completes their own SOFTER profile fields (contact, DOB,
 * and - for staff - qualifications/bio). Deliberately narrowed to
 * these: identity, class/grade, country, guardian and joined date are admin-owned, so
 * the RLS own-row client is never handed them here even if a caller forwarded them.
 * An empty field clears it (the settings form renders them all).
 */
export async function updateOwnProfileDetails(
  actor: Pick<Profile, 'id'>,
  patch: SelfProfileDetailsInput,
): Promise<void> {
  const nn = (v?: string) => (v && v.trim() ? v.trim() : null)
  await updateOwnProfileRow(actor.id, {
    phone: nn(patch.phone),
    date_of_birth: nn(patch.date_of_birth),
    qualifications: nn(patch.qualifications),
    bio: nn(patch.bio),
  })
  await auditPrivilegedAction(actor, 'profile.details', 'profile', actor.id)
}

/** Self-service password change. Real mode updates the auth account; mock mode
 * mirrors the password onto the seeded profile row used by the local auth shim. */
export async function changeOwnPassword(
  actor: Pick<Profile, 'id' | 'email'>,
  password: string,
  currentPassword: string,
): Promise<void> {
  // Throttle this sensitive account-mutation path like every other write in the
  // app - a hijacked session shouldn't be able to hammer or lock the account.
  if (!(await rateLimitShared(`password-change:${actor.id}`, { limit: 5, windowSeconds: 10 * 60 })).ok) {
    throw new RateLimitError('Too many password changes. Please wait a few minutes and try again.')
  }
  // Re-authenticate before re-keying the account. Without this a stolen COOKIE is a
  // full account takeover in one step: set a new password, and signOutOwnOtherSessions
  // below then evicts the real owner while scope:'others' preserves the attacker's
  // session. The email door has verified the current password since A-04's first half;
  // this is the same door, and it was the simpler way in.
  if (!(await verifyOwnPassword(actor.email ?? '', currentPassword))) {
    throw new ValidationError('Current password is incorrect.')
  }
  if (actor.email && !passwordAvoidsEmail(password, actor.email)) {
    throw new ValidationError('Password must not contain your email name.')
  }
  if (isMock()) {
    await updateProfile(actor.id, { password })
  } else {
    await updateOwnAuthPassword(password)
    // A password change must re-secure the account everywhere, not just here. Revoke
    // every OTHER session (keeping this one) so a previously-captured session on another
    // device can't outlive the password it no longer knows. Best-effort: the password IS
    // already changed, so a GoTrue hiccup here must not fail the whole change - log it.
    try {
      await signOutOwnOtherSessions()
    } catch (error) {
      logError('profile.password.signOutOthers', error)
    }
  }
  await auditPrivilegedAction(actor, 'profile.password', 'profile', actor.id)
  // Tell the owner their own credential changed. If they did not do it, this is the only
  // signal that somebody else is holding their session.
  await notifyBestEffort([actor.id], {
    kind: 'security',
    title: 'Your password was changed',
    body: 'If this was not you, contact the academy immediately.',
    link: '/settings',
  })
}

/** Self-service email change. Requires re-authentication with the CURRENT password:
 *  changing the login email is an account-takeover primitive (it moves where password
 *  resets and the login itself go), so a merely-open session - e.g. an attacker on a
 *  borrowed/forgotten device - must not be enough. Verifying the password proves the
 *  actor knows the credential, and does so WITHOUT signing them out (revoking sessions
 *  here would help such an attacker: it kills the owner's other devices, not theirs).
 *  Mock mirrors the new email onto the profile row the local auth shim signs in against;
 *  real mode updates the Supabase auth account AND the profile so sign-in (auth) and
 *  display/lookups (profiles) stay in sync. */
export async function changeOwnEmail(
  actor: Pick<Profile, 'id' | 'auth_user_id' | 'email'>,
  newEmail: string,
  currentPassword: string,
): Promise<void> {
  if (!(await rateLimitShared(`email-change:${actor.id}`, { limit: 5, windowSeconds: 10 * 60 })).ok) {
    throw new RateLimitError('Too many email changes. Please wait a few minutes and try again.')
  }
  if (!(await verifyOwnPassword(actor.email ?? '', currentPassword))) {
    throw new ValidationError('Current password is incorrect.')
  }
  const email = newEmail.trim().toLowerCase()
  // No-op if unchanged, so a resubmit doesn't trip the "already in use" check.
  if (email === (actor.email ?? '').trim().toLowerCase()) return
  const existing = await getProfileByEmail(email)
  if (existing && existing.id !== actor.id) {
    throw new ValidationError('That email is already in use.')
  }
  if (isMock()) {
    await updateProfile(actor.id, { email })
  } else {
    // Auth first: if Supabase rejects (e.g. taken at the auth layer) the profile
    // row is left untouched, so the two never diverge on a failed change.
    if (actor.auth_user_id) {
      try {
        await updateAuthUserEmail(actor.auth_user_id, email)
      } catch (authError) {
        const msg = authError instanceof Error ? authError.message.toLowerCase() : ''
        if (
          msg.includes('already') ||
          msg.includes('exists') ||
          msg.includes('registered') ||
          msg.includes('duplicate')
        ) {
          throw new ValidationError('That email is already in use.')
        }
        throw authError
      }
    }
    try {
      await updateProfile(actor.id, { email })
    } catch (error) {
      // The two live in different systems, so no transaction spans them. Put sign-in back on
      // the address the profile still holds: otherwise the person signs in with one email while
      // re-authentication checks the other, and every later credential change is refused.
      if (actor.auth_user_id && actor.email) {
        await updateAuthUserEmail(actor.auth_user_id, actor.email).catch((revertError) =>
          logError('profile.email.revertAuth', revertError, { profileId: actor.id }),
        )
      }
      throw error
    }
  }
  await auditPrivilegedAction(actor, 'profile.email', 'profile', actor.id)
  await notifyBestEffort([actor.id], {
    kind: 'security',
    title: 'Your sign-in email was changed',
    body: `Sign in with ${email} from now on.`,
    link: '/settings',
  })
  // ...and the PREVIOUS address directly. The notifier resolves addresses from the profile,
  // which now holds the new one - so notifying only that tells whoever made the change and
  // leaves the person who needs to know with nothing.
  const previous = (actor.email ?? '').trim()
  if (previous) {
    await enqueuePendingEmails([
      {
        to_email: previous,
        subject: 'Your sign-in email was changed',
        html:
          `<p>The sign-in email for your Cert-Ed Academia account was changed to ${escapeHtml(email)}.</p>` +
          `<p>If this was not you, contact the academy immediately.</p>`,
      },
    ]).catch((error) => logError('profile.email.notifyPrevious', error, { profileId: actor.id }))
  }
}
