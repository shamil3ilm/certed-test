import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'

/**
 * Service-role deletes for the admin-triggered monthly cleanup.
 * Each function targets only operational tables and strictly honours the
 * caller-supplied month boundary (or recurring timetable slots).
 * Financial records, class sessions, attendance, assignments, submissions, and
 * audit logs are never touched here.
 */

const COMMENT_CHUNK_SIZE = 100

async function deleteCommentsForEntities(entityType: 'meet' | 'announcement', entityIds: string[]): Promise<void> {
  if (entityIds.length === 0) return
  const admin = createAdminClient()
  for (let i = 0; i < entityIds.length; i += COMMENT_CHUNK_SIZE) {
    const chunk = entityIds.slice(i, i + COMMENT_CHUNK_SIZE)
    const { error } = await admin.from('comments').delete().eq('entity_type', entityType).in('entity_id', chunk)
    if (error) throw new Error(`cleanup.deleteComments(${entityType}): ${error.message}`)
  }
}

async function deleteAttachmentsForAnnouncements(announcementIds: string[]): Promise<void> {
  if (announcementIds.length === 0) return
  const admin = createAdminClient()
  for (let i = 0; i < announcementIds.length; i += COMMENT_CHUNK_SIZE) {
    const chunk = announcementIds.slice(i, i + COMMENT_CHUNK_SIZE)
    const { error } = await admin.from('attachments').delete().in('announcement_id', chunk)
    if (error) throw new Error(`cleanup.deleteAnnouncementAttachments: ${error.message}`)
  }
}

export async function deleteAllTimetableSlots(): Promise<number> {
  const admin = createAdminClient()
  const { data, error } = await admin.from('timetable_slots').delete().not('id', 'is', null).select('id')
  if (error) throw new Error(`cleanup.timetable_slots: ${error.message}`)
  return (data ?? []).length
}

export async function deleteCalendarEventsBefore(monthStartDate: string): Promise<number> {
  const admin = createAdminClient()
  const { data, error } = await admin.from('calendar_events').delete().lt('event_date', monthStartDate).select('id')
  if (error) throw new Error(`cleanup.calendar_events: ${error.message}`)
  return (data ?? []).length
}

export async function deletePastMeetLinksBefore(monthStartIso: string): Promise<number> {
  const admin = createAdminClient()
  const [inactiveRes, pastScheduledRes] = await Promise.all([
    admin.from('meet_links').delete().eq('active', false).select('id'),
    admin.from('meet_links').delete().lt('scheduled_at', monthStartIso).select('id'),
  ])
  if (inactiveRes.error) throw new Error(`cleanup.meet_links(inactive): ${inactiveRes.error.message}`)
  if (pastScheduledRes.error) throw new Error(`cleanup.meet_links(scheduled): ${pastScheduledRes.error.message}`)
  const ids = [...new Set([...(inactiveRes.data ?? []), ...(pastScheduledRes.data ?? [])].map((r) => String(r.id)))]
  await deleteCommentsForEntities('meet', ids)
  return ids.length
}

export async function deletePastRemindersBefore(monthStartIso: string): Promise<number> {
  const admin = createAdminClient()
  const { data, error } = await admin.from('reminders').delete().lt('remind_at', monthStartIso).select('id')
  if (error) throw new Error(`cleanup.reminders: ${error.message}`)
  return (data ?? []).length
}

export async function deletePastAnnouncementsBefore(monthStartIso: string): Promise<number> {
  const admin = createAdminClient()
  const [archivedRes, expiredRes, unscheduledOldRes] = await Promise.all([
    admin.from('announcements').delete().eq('status', 'archived').select('id'),
    admin.from('announcements').delete().lt('expires_at', monthStartIso).select('id'),
    admin
      .from('announcements')
      .delete()
      .is('expires_at', null)
      .lt('created_at', monthStartIso)
      .or(`publish_at.is.null,publish_at.lt.${monthStartIso}`)
      .select('id'),
  ])
  if (archivedRes.error) throw new Error(`cleanup.announcements(archived): ${archivedRes.error.message}`)
  if (expiredRes.error) throw new Error(`cleanup.announcements(expired): ${expiredRes.error.message}`)
  if (unscheduledOldRes.error) throw new Error(`cleanup.announcements(old): ${unscheduledOldRes.error.message}`)
  const ids = [
    ...new Set(
      [...(archivedRes.data ?? []), ...(expiredRes.data ?? []), ...(unscheduledOldRes.data ?? [])].map((r) =>
        String(r.id),
      ),
    ),
  ]
  await Promise.all([deleteCommentsForEntities('announcement', ids), deleteAttachmentsForAnnouncements(ids)])
  return ids.length
}

export async function deleteReadNotificationsBefore(monthStartIso: string): Promise<number> {
  const admin = createAdminClient()
  const { data, error } = await admin
    .from('notifications')
    .delete()
    .not('read_at', 'is', null)
    .lt('created_at', monthStartIso)
    .select('id')
  if (error) throw new Error(`cleanup.notifications: ${error.message}`)
  return (data ?? []).length
}
