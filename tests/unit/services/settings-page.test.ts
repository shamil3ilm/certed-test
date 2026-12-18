import { describe, expect, it, vi, beforeEach } from 'vitest'
import { loadSettingsPageData } from '@/lib/services/page-data/settings-page'

vi.mock('@/lib/permission/personas', () => ({
  loadPersonaFlags: vi.fn(),
}))
vi.mock('@/lib/services/consents', () => ({ getConsentStatus: vi.fn() }))
vi.mock('@/lib/services/notification-preferences', () => ({ getMyMutedKeys: vi.fn(async () => []) }))

import { loadPersonaFlags } from '@/lib/permission/personas'
import { getConsentStatus } from '@/lib/services/consents'

const CONSENT = {
  acceptedTermsVersion: '2026-08-25',
  acceptedPrivacyVersion: '2026-08-25',
  acceptedAt: '2026-08-25T00:00:00.000Z',
  currentTermsVersion: '2026-08-25',
  currentPrivacyVersion: '2026-08-25',
  withdrawnAt: null,
  upToDate: true,
}

const tutor = {
  id: 'teach-1',
  email: 't@x.c',
  full_name: null,
  role: 'tutor',
  status: 'active',
  class_level: null,
  auth_user_id: 'auth-1',
} as any
const student = {
  id: 'stud-1',
  email: 's@x.c',
  full_name: null,
  role: 'student',
  status: 'active',
  class_level: 'Grade 8',
  auth_user_id: 'auth-2',
} as any
const subAdmin = {
  id: 'sa-1',
  email: 'sa@x.c',
  full_name: null,
  role: 'sub_admin',
  status: 'active',
  class_level: null,
  auth_user_id: 'auth-sa',
} as any
beforeEach(() => vi.clearAllMocks())

describe('loadSettingsPageData', () => {
  it('maps saved and error query state into stable alert objects for non-student', async () => {
    vi.mocked(loadPersonaFlags).mockResolvedValueOnce({
      personas: [],
      isAdmin: false,
      isSubAdmin: false,
      isTutor: true,
      isManager: true,
      isStudent: false,
      isMentor: false,
    } as any)
    vi.mocked(getConsentStatus).mockResolvedValueOnce(CONSENT)
    expect(await loadSettingsPageData(tutor, { saved: 'profile', error: 'password' }, false)).toEqual({
      alerts: [
        { tone: 'success', message: 'Profile updated.' },
        {
          tone: 'error',
          message:
            'Password must be at least 8 characters with uppercase, lowercase, a number, and a special character.',
        },
      ],
      showStudentClass: false,
      studentClassLabel: '-',
      passwordHelpText: 'This becomes your sign-in password.',
      roleLabel: 'Tutor',
      consent: CONSENT,
      mutedKeys: [],
    })
  })

  it('exposes student-specific class display and mock password help text', async () => {
    vi.mocked(loadPersonaFlags).mockResolvedValueOnce({
      personas: [],
      isAdmin: false,
      isSubAdmin: false,
      isTutor: false,
      isManager: false,
      isStudent: true,
      isMentor: false,
    } as any)
    vi.mocked(getConsentStatus).mockResolvedValueOnce(CONSENT)
    expect(await loadSettingsPageData(student, { saved: 'password' }, true)).toEqual({
      alerts: [{ tone: 'success', message: 'Password changed.' }],
      showStudentClass: true,
      studentClassLabel: 'Grade 8',
      passwordHelpText: 'This becomes your sign-in password. (Demo mode stores it locally.)',
      roleLabel: 'Student',
      consent: CONSENT,
      mutedKeys: [],
    })
  })

  it('surfaces profile, details, password mismatch, and missing current password alerts', async () => {
    vi.mocked(loadPersonaFlags).mockResolvedValue({
      personas: [],
      isAdmin: false,
      isSubAdmin: false,
      isTutor: true,
      isManager: true,
      isStudent: false,
      isMentor: false,
    } as any)
    vi.mocked(getConsentStatus).mockResolvedValue(CONSENT)

    const profileDetails = await loadSettingsPageData(tutor, { error: 'details' }, false)
    expect(profileDetails.alerts).toEqual([
      { tone: 'error', message: 'Check your personal details (phone, date of birth, qualifications, and bio).' },
    ])

    const pwMismatch = await loadSettingsPageData(tutor, { error: 'password_mismatch' }, false)
    expect(pwMismatch.alerts).toEqual([{ tone: 'error', message: 'Passwords do not match.' }])

    const pwCurrentMissing = await loadSettingsPageData(tutor, { error: 'password_current_missing' }, false)
    expect(pwCurrentMissing.alerts).toEqual([{ tone: 'error', message: 'Enter your current password.' }])

    const emailAndPw = await loadSettingsPageData(tutor, { error: 'email_and_password' }, false)
    expect(emailAndPw.alerts).toEqual([
      { tone: 'error', message: 'Enter a valid email address and your current password.' },
    ])
  })

  it('labels the second admin tier "Admin" - the same word the header uses', async () => {
    // labelFromFlags restates the wording instead of calling personaLabel, and its own comment
    // says the two must stay in step. This is the assertion that catches them drifting apart.
    vi.mocked(loadPersonaFlags).mockResolvedValueOnce({
      personas: [],
      isAdmin: false,
      isSubAdmin: true,
      isTutor: false,
      isManager: false,
      isStudent: false,
      isMentor: false,
    } as any)
    vi.mocked(getConsentStatus).mockResolvedValueOnce(CONSENT)
    const data = await loadSettingsPageData(subAdmin, {}, false)
    expect(data.roleLabel).toBe('Admin')
  })
})
