/**
 * Shared metadata and normalization for the admin-configured monthly cleanup policy.
 * Pure data and helpers - safe to import from client, server, or data layers.
 *
 * Financial records (receipts/payslips), class sessions, attendance, assignments,
 * submissions, grades, and audit logs are never eligible for cleanup.
 */

export const CLEANUP_KEYS = [
  'timetable_slots',
  'calendar_events',
  'meet_links',
  'reminders',
  'announcements',
  'notifications',
] as const

export type CleanupKey = (typeof CLEANUP_KEYS)[number]

export type CleanupPolicy = Record<CleanupKey, boolean>

export const DEFAULT_CLEANUP_POLICY: CleanupPolicy = {
  timetable_slots: false,
  calendar_events: false,
  meet_links: false,
  reminders: false,
  announcements: false,
  notifications: false,
}

export const CLEANUP_ITEMS: ReadonlyArray<{
  key: CleanupKey
  label: string
  description: string
}> = [
  {
    key: 'timetable_slots',
    label: 'Timetable slots',
    description: 'Clears the weekly recurring timetable slots so the next month starts fresh.',
  },
  {
    key: 'calendar_events',
    label: 'Past calendar events & holidays',
    description: 'Erases one-off calendar events and holidays dated before the current month.',
  },
  {
    key: 'meet_links',
    label: 'Past or inactive meet links',
    description: 'Erases inactive video links and scheduled links from before the current month.',
  },
  {
    key: 'reminders',
    label: 'Past reminders',
    description: 'Erases reminders scheduled before the current month.',
  },
  {
    key: 'announcements',
    label: 'Past or archived announcements',
    description: 'Erases archived, expired, and prior-month class/academy announcements.',
  },
  {
    key: 'notifications',
    label: 'Read notifications',
    description: 'Erases read in-app notifications from before the current month.',
  },
]

export function normalizeCleanupPolicy(raw: Record<string, unknown> | null | undefined): CleanupPolicy {
  const out: CleanupPolicy = { ...DEFAULT_CLEANUP_POLICY }
  if (!raw || typeof raw !== 'object') return out
  for (const key of CLEANUP_KEYS) {
    if (typeof raw[key] === 'boolean') out[key] = raw[key]
  }
  return out
}
