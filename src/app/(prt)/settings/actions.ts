'use server'
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { requireActiveProfile } from '@/lib/auth/require-role'
import { RateLimitError, ValidationError } from '@/lib/errors'
import { updateOwnProfile, updateOwnProfileDetails, changeOwnPassword, changeOwnEmail } from '@/lib/services/users'
import { reaffirmCurrentConsent, withdrawConsent } from '@/lib/services/consents'
import { setMyMutedKeys } from '@/lib/services/notification-preferences'
import { MUTABLE_NOTIFICATION_KEYS } from '@/lib/notifications/keys'
import {
  updateProfileSchema,
  selfProfileDetailsSchema,
  changePasswordSchema,
  changeEmailSchema,
} from '@/lib/validation/user'

export async function updateProfileAction(formData: FormData) {
  const me = await requireActiveProfile()
  const parsed = updateProfileSchema.safeParse({ full_name: formData.get('full_name') ?? undefined })
  if (!parsed.success) redirect('/settings?error=profile')

  await updateOwnProfile(me, { full_name: parsed.data.full_name || null })
  revalidatePath('/settings')
  redirect('/settings?saved=profile')
}

/** Self-complete the softer profile fields (contact, DOB, bio). */
export async function updateProfileDetailsAction(formData: FormData) {
  const me = await requireActiveProfile()
  const get = (name: string) => (formData.get(name) as string) || undefined
  const parsed = selfProfileDetailsSchema.safeParse({
    phone: get('phone'),
    date_of_birth: get('date_of_birth'),
    qualifications: get('qualifications'),
    bio: get('bio'),
  })
  if (!parsed.success) redirect('/settings?error=details')

  await updateOwnProfileDetails(me, parsed.data)
  revalidatePath('/settings')
  redirect('/settings?saved=details')
}

/**
 * Save which kinds of notice the person wants. The form lists what they WANT (a ticked box is a
 * notice that arrives), so the muted set is every mutable kind that was left unticked.
 */
export async function saveNotificationPreferencesAction(formData: FormData) {
  const me = await requireActiveProfile()
  const wanted = new Set(formData.getAll('want').map(String))
  const muted = MUTABLE_NOTIFICATION_KEYS.map((k) => k.key).filter((key) => !wanted.has(key))
  await setMyMutedKeys(me, muted)
  revalidatePath('/settings')
  redirect('/settings?saved=notifications')
}

export async function changePasswordAction(formData: FormData) {
  const me = await requireActiveProfile()
  const parsed = changePasswordSchema.safeParse({
    password: formData.get('password'),
    confirm: formData.get('confirm'),
    current_password: formData.get('current_password'),
  })
  if (!parsed.success) {
    const paths = new Set(parsed.error.issues.map((issue) => issue.path[0]))
    if (paths.has('current_password')) redirect('/settings?error=password_current_missing')
    if (paths.has('confirm') && !paths.has('password')) redirect('/settings?error=password_mismatch')
    redirect('/settings?error=password')
  }

  try {
    await changeOwnPassword(me, parsed.data.password, parsed.data.current_password)
  } catch (error) {
    // redirect() throws NEXT_REDIRECT, so it must stay outside this catch.
    if (error instanceof RateLimitError) redirect('/settings?error=password_limit')
    // A wrong current password is the user's mistake, not a fault - say which one it was
    // instead of the generic "check the form" that a validation failure produces.
    if (error instanceof ValidationError) {
      redirect(
        error.message.includes('email name')
          ? '/settings?error=password_email_name'
          : '/settings?error=password_current',
      )
    }
    throw error
  }
  revalidatePath('/settings')
  redirect('/settings?saved=password')
}

export async function changeEmailAction(formData: FormData) {
  const me = await requireActiveProfile()
  const parsed = changeEmailSchema.safeParse({
    email: formData.get('new_email'),
    current_password: formData.get('current_password'),
  })
  if (!parsed.success) {
    const paths = new Set(parsed.error.issues.map((issue) => issue.path[0]))
    if (paths.has('email') && paths.has('current_password')) redirect('/settings?error=email_and_password')
    if (paths.has('current_password')) redirect('/settings?error=email_password_missing')
    redirect('/settings?error=email')
  }

  try {
    await changeOwnEmail(me, parsed.data.email, parsed.data.current_password)
  } catch (error) {
    // redirect() throws NEXT_REDIRECT, so it must stay outside this catch.
    if (error instanceof RateLimitError) redirect('/settings?error=email_limit')
    // A wrong current password and a taken email are both ValidationError; distinguish
    // them so the form can tell the user which one to fix.
    if (error instanceof ValidationError) {
      redirect(error.message.includes('password') ? '/settings?error=email_password' : '/settings?error=email_taken')
    }
    throw error
  }
  revalidatePath('/settings')
  redirect('/settings?saved=email')
}

/** Record a fresh acceptance of the CURRENT Terms + Privacy Policy - the self-service
 *  re-acceptance the settings page offers when the policies have changed since the
 *  person last accepted. Append-only: it never edits or erases prior records. */
export async function reaffirmConsentAction() {
  const me = await requireActiveProfile()
  await reaffirmCurrentConsent(me.id)
  revalidatePath('/settings')
  redirect('/settings?saved=consent')
}

/**
 * Withdraw the standing consent (N-07). The privacy policy offers withdrawal and there was
 * no way to exercise it. This records the withdrawal against the append-only log; it does
 * NOT erase the account, which is a separate and heavier request.
 */
export async function withdrawConsentAction() {
  const me = await requireActiveProfile()
  await withdrawConsent(me.id)
  revalidatePath('/settings')
  redirect('/settings?saved=consent_withdrawn')
}
