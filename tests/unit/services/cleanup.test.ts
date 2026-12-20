import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/permission/personas', () => ({ requireAdminPersona: vi.fn() }))
vi.mock('@/lib/services/finance/org-settings', () => ({
  getOrgSettings: vi.fn(),
  getInstituteTimeZone: vi.fn(),
}))
vi.mock('@/lib/data/org-settings', () => ({
  updateCleanupPolicy: vi.fn(),
  stampLastCleanupAt: vi.fn(),
}))
vi.mock('@/lib/data/cleanup', () => ({
  deleteAllTimetableSlots: vi.fn(),
  deleteCalendarEventsBefore: vi.fn(),
  deletePastMeetLinksBefore: vi.fn(),
  deletePastRemindersBefore: vi.fn(),
  deletePastAnnouncementsBefore: vi.fn(),
  deleteReadNotificationsBefore: vi.fn(),
}))
vi.mock('@/lib/services/service-helpers', () => ({ auditPrivilegedAction: vi.fn() }))

import { DEFAULT_CLEANUP_POLICY, normalizeCleanupPolicy } from '@/lib/cleanup/policy'
import {
  deleteAllTimetableSlots,
  deleteCalendarEventsBefore,
  deletePastAnnouncementsBefore,
  deletePastMeetLinksBefore,
  deletePastRemindersBefore,
  deleteReadNotificationsBefore,
} from '@/lib/data/cleanup'
import { stampLastCleanupAt, updateCleanupPolicy } from '@/lib/data/org-settings'
import { ValidationError } from '@/lib/errors'
import { requireAdminPersona } from '@/lib/permission/personas'
import { runMonthlyCleanup, saveCleanupPolicy, validateCleanupPolicyInput } from '@/lib/services/cleanup'
import { getInstituteTimeZone, getOrgSettings } from '@/lib/services/finance/org-settings'
import { auditPrivilegedAction } from '@/lib/services/service-helpers'

const admin = { id: 'admin-1', role: 'admin', status: 'active' } as any

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(requireAdminPersona).mockResolvedValue(undefined as any)
  vi.mocked(getInstituteTimeZone).mockResolvedValue('Asia/Kolkata')
  vi.mocked(getOrgSettings).mockResolvedValue({ cleanup_policy: DEFAULT_CLEANUP_POLICY } as any)
})

describe('normalizeCleanupPolicy', () => {
  it('fills missing keys from defaults', () => {
    expect(normalizeCleanupPolicy({ timetable_slots: false, announcements: true })).toEqual({
      ...DEFAULT_CLEANUP_POLICY,
      timetable_slots: false,
      announcements: true,
    })
  })
})

describe('validateCleanupPolicyInput', () => {
  it('accepts a full boolean map and rejects partial payloads', () => {
    expect(validateCleanupPolicyInput(DEFAULT_CLEANUP_POLICY)).toEqual(DEFAULT_CLEANUP_POLICY)
    expect(() => validateCleanupPolicyInput({ timetable_slots: true })).toThrow(ValidationError)
  })
})

describe('saveCleanupPolicy', () => {
  it('requires admin, persists the Keep/Erase toggles, and audits the update', async () => {
    const next = { ...DEFAULT_CLEANUP_POLICY, announcements: true }
    const saved = await saveCleanupPolicy(admin, next)
    expect(saved).toEqual(next)
    expect(requireAdminPersona).toHaveBeenCalledWith(admin)
    expect(updateCleanupPolicy).toHaveBeenCalledWith(next)
    expect(auditPrivilegedAction).toHaveBeenCalledWith(
      admin,
      'org.cleanup_policy_update',
      'org_settings',
      'org_settings',
    )
  })
})

describe('runMonthlyCleanup', () => {
  it('rejects running cleanup when every category is set to Keep', async () => {
    const keepAll = {
      timetable_slots: false,
      calendar_events: false,
      meet_links: false,
      reminders: false,
      announcements: false,
      notifications: false,
    }
    await expect(runMonthlyCleanup(admin, keepAll)).rejects.toBeInstanceOf(ValidationError)
    expect(deleteAllTimetableSlots).not.toHaveBeenCalled()
    expect(stampLastCleanupAt).not.toHaveBeenCalled()
  })

  it('erases only checked categories, keeps unchecked ones untouched, stamps last_cleanup_at, and audits counts', async () => {
    vi.mocked(deleteAllTimetableSlots).mockResolvedValueOnce(12)
    vi.mocked(deletePastRemindersBefore).mockResolvedValueOnce(4)
    vi.mocked(deleteReadNotificationsBefore).mockResolvedValueOnce(9)

    const policy = {
      timetable_slots: true,
      calendar_events: false,
      meet_links: false,
      reminders: true,
      announcements: false,
      notifications: true,
    }

    const summary = await runMonthlyCleanup(admin, policy)

    expect(updateCleanupPolicy).toHaveBeenCalledWith(policy)
    expect(deleteAllTimetableSlots).toHaveBeenCalledTimes(1)
    expect(deleteCalendarEventsBefore).not.toHaveBeenCalled()
    expect(deletePastMeetLinksBefore).not.toHaveBeenCalled()
    expect(deletePastRemindersBefore).toHaveBeenCalledTimes(1)
    expect(deletePastAnnouncementsBefore).not.toHaveBeenCalled()
    expect(deleteReadNotificationsBefore).toHaveBeenCalledTimes(1)
    expect(stampLastCleanupAt).toHaveBeenCalledWith(summary.ranAt)
    expect(summary.counts).toEqual({
      timetable_slots: 12,
      calendar_events: 0,
      meet_links: 0,
      reminders: 4,
      announcements: 0,
      notifications: 9,
    })
    expect(summary.totalDeleted).toBe(25)
    expect(auditPrivilegedAction).toHaveBeenCalledWith(
      admin,
      'org.monthly_cleanup',
      'org_settings',
      'org_settings',
      summary.counts,
    )
  })
})
