import 'server-only'
import { z } from 'zod'
import type { Profile } from '@/lib/auth/profile'
import { CLEANUP_KEYS, normalizeCleanupPolicy, type CleanupKey, type CleanupPolicy } from '@/lib/cleanup/policy'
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
import { getInstituteTimeZone, getOrgSettings } from '@/lib/services/finance/org-settings'
import { auditPrivilegedAction } from '@/lib/services/service-helpers'
import { zonedDayStartMs } from '@/lib/time/expand-slots'
import { todayInZone } from '@/lib/time/format'

const cleanupPolicySchema = z.object({
  timetable_slots: z.boolean(),
  calendar_events: z.boolean(),
  meet_links: z.boolean(),
  reminders: z.boolean(),
  announcements: z.boolean(),
  notifications: z.boolean(),
})

export function validateCleanupPolicyInput(raw: unknown): CleanupPolicy {
  const parsed = cleanupPolicySchema.safeParse(raw)
  if (!parsed.success) {
    throw new ValidationError('Invalid cleanup settings.')
  }
  return parsed.data
}

export async function saveCleanupPolicy(actor: Profile, policy: CleanupPolicy): Promise<CleanupPolicy> {
  await requireAdminPersona(actor)
  await updateCleanupPolicy(policy)
  await auditPrivilegedAction(actor, 'org.cleanup_policy_update', 'org_settings', 'org_settings')
  return policy
}

export type CleanupRunSummary = {
  ranAt: string
  counts: Record<CleanupKey, number>
  totalDeleted: number
}

/**
 * Execute the admin's Keep/Erase cleanup policy against prior-month operational
 * records (plus recurring timetable slots if marked for erase). Never touches
 * financial documents, sessions, attendance, assignments, submissions, or audit logs.
 */
export async function runMonthlyCleanup(actor: Profile, policyInput?: CleanupPolicy): Promise<CleanupRunSummary> {
  await requireAdminPersona(actor)
  const org = await getOrgSettings()
  const policy = policyInput ?? normalizeCleanupPolicy(org.cleanup_policy)

  if (!CLEANUP_KEYS.some((key) => policy[key])) {
    throw new ValidationError('Select at least one category to erase before running cleanup.')
  }

  // Persist the current selection alongside the run so the admin's Keep/Erase choices stay in check.
  if (policyInput) {
    await updateCleanupPolicy(policy)
  }

  const tz = await getInstituteTimeZone()
  const monthStartDate = `${todayInZone(tz).slice(0, 7)}-01`
  const monthStartIso = new Date(zonedDayStartMs(monthStartDate, tz)).toISOString()

  const counts: Record<CleanupKey, number> = {
    timetable_slots: policy.timetable_slots ? await deleteAllTimetableSlots() : 0,
    calendar_events: policy.calendar_events ? await deleteCalendarEventsBefore(monthStartDate) : 0,
    meet_links: policy.meet_links ? await deletePastMeetLinksBefore(monthStartIso) : 0,
    reminders: policy.reminders ? await deletePastRemindersBefore(monthStartIso) : 0,
    announcements: policy.announcements ? await deletePastAnnouncementsBefore(monthStartIso) : 0,
    notifications: policy.notifications ? await deleteReadNotificationsBefore(monthStartIso) : 0,
  }

  const ranAt = new Date().toISOString()
  await stampLastCleanupAt(ranAt)
  await auditPrivilegedAction(actor, 'org.monthly_cleanup', 'org_settings', 'org_settings', counts)

  const totalDeleted = Object.values(counts).reduce((sum, n) => sum + n, 0)
  return { ranAt, counts, totalDeleted }
}
