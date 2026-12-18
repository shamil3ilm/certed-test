import type { Profile } from '@/lib/auth/profile'
import { loadPersonaFlags } from '@/lib/permission/personas'
import { getConsentStatus, type ConsentStatus } from '@/lib/services/consents'
import { getMyMutedKeys } from '@/lib/services/notification-preferences'

export type SettingsSearchParams = {
  saved?: string
  error?: string
}

type SettingsAlert = {
  tone: 'success' | 'error'
  message: string
}

type SettingsPageData = {
  alerts: SettingsAlert[]
  showStudentClass: boolean
  studentClassLabel: string
  passwordHelpText: string
  roleLabel: string
  consent: ConsentStatus
  /** The kinds of notice this person has muted. */
  mutedKeys: readonly string[]
}

/** Highest-privilege label from persona flags - persona-native, not profiles.role.
 *  Must stay in step with personaLabel() in @/lib/ui, which labels the header:
 *  a tutor who also mentors is the hybrid "Tutor & Mentor", and mentor authority
 *  counts scoped personas (a tutor-who-mentors has no GLOBAL mentor persona). */
function labelFromFlags(flags: {
  isAdmin: boolean
  isSubAdmin: boolean
  isTutor: boolean
  isStudent: boolean
  hasMentorAuthority: boolean
}): string {
  if (flags.isAdmin) return 'Super Admin'
  if (flags.isSubAdmin) return 'Admin'
  if (flags.isTutor) return flags.hasMentorAuthority ? 'Tutor & Mentor' : 'Tutor'
  if (flags.hasMentorAuthority) return 'Mentor'
  return flags.isStudent ? 'Student' : 'Member'
}

export async function loadSettingsPageData(
  actor: Profile,
  searchParams: SettingsSearchParams,
  isMockMode: boolean,
): Promise<SettingsPageData> {
  const alerts: SettingsAlert[] = []

  if (searchParams.saved === 'notifications') {
    alerts.push({ tone: 'success', message: 'Notification settings saved.' })
  }

  if (searchParams.saved === 'profile') {
    alerts.push({ tone: 'success', message: 'Profile updated.' })
  }
  if (searchParams.error === 'profile') {
    alerts.push({ tone: 'error', message: 'Enter a valid full name (up to 120 characters).' })
  }
  if (searchParams.error === 'details') {
    alerts.push({
      tone: 'error',
      message: 'Check your personal details (phone, date of birth, qualifications, and bio).',
    })
  }
  if (searchParams.saved === 'password') {
    alerts.push({ tone: 'success', message: 'Password changed.' })
  }
  if (searchParams.error === 'password') {
    alerts.push({
      tone: 'error',
      message: 'Password must be at least 8 characters with uppercase, lowercase, a number, and a special character.',
    })
  }
  if (searchParams.error === 'password_mismatch') {
    alerts.push({
      tone: 'error',
      message: 'Passwords do not match.',
    })
  }
  if (searchParams.error === 'password_current_missing') {
    alerts.push({
      tone: 'error',
      message: 'Enter your current password.',
    })
  }
  if (searchParams.error === 'password_email_name') {
    alerts.push({
      tone: 'error',
      message: 'Password must not contain your email name.',
    })
  }
  if (searchParams.error === 'password_limit') {
    alerts.push({
      tone: 'error',
      message: 'Too many password changes. Please wait a few minutes and try again.',
    })
  }
  if (searchParams.saved === 'consent_withdrawn') {
    alerts.push({
      tone: 'success',
      message: 'Consent withdrawn. Your acceptance stays on record as history, marked as withdrawn.',
    })
  }
  if (searchParams.error === 'password_current') {
    alerts.push({
      tone: 'error',
      message: 'Current password is incorrect. Your password has not been changed.',
    })
  }
  if (searchParams.saved === 'email') {
    alerts.push({ tone: 'success', message: 'Email updated.' })
  }
  if (searchParams.error === 'email') {
    alerts.push({ tone: 'error', message: 'Enter a valid email address.' })
  }
  if (searchParams.error === 'email_password_missing') {
    alerts.push({ tone: 'error', message: 'Enter your current password to change your email.' })
  }
  if (searchParams.error === 'email_and_password') {
    alerts.push({ tone: 'error', message: 'Enter a valid email address and your current password.' })
  }
  if (searchParams.error === 'email_taken') {
    alerts.push({ tone: 'error', message: 'That email is already in use.' })
  }
  if (searchParams.error === 'email_password') {
    alerts.push({ tone: 'error', message: 'That current password is incorrect - your email was not changed.' })
  }
  if (searchParams.error === 'email_limit') {
    alerts.push({ tone: 'error', message: 'Too many email changes. Please wait a few minutes and try again.' })
  }
  if (searchParams.saved === 'consent') {
    alerts.push({ tone: 'success', message: 'Thanks - your acceptance of the current policies is recorded.' })
  }

  const [flags, consent, mutedKeys] = await Promise.all([
    loadPersonaFlags(actor.id),
    getConsentStatus(actor.id),
    getMyMutedKeys(),
  ])
  const showStudentClass =
    flags.isStudent && !flags.isAdmin && !flags.isSubAdmin && !flags.isTutor && !flags.hasMentorAuthority

  return {
    alerts,
    showStudentClass,
    studentClassLabel: actor.class_level ?? '-',
    passwordHelpText: isMockMode
      ? 'This becomes your sign-in password. (Demo mode stores it locally.)'
      : 'This becomes your sign-in password.',
    roleLabel: labelFromFlags(flags),
    consent,
    mutedKeys,
  }
}
