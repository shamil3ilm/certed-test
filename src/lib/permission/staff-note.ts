import 'server-only'
import type { Profile } from '@/lib/auth/profile'
import { getActorContext } from '@/lib/session/actor-context'
import { canWriteClass } from './class-write'

/**
 * May `actor` write the staff-PRIVATE note on a class session for `classId`?
 *
 * Scoped both to the capability (`manageClassContent` - tutors, mentors, admins) AND to
 * the specific class (`canWriteClass`), so holding a persona or override in one class
 * never leaks write access onto an unrelated class.
 */
export async function canEditStaffNote(actor: Profile, classId: string): Promise<boolean> {
  if (!(await getActorContext()).capabilities.allowed.has('manageClassContent')) return false
  return canWriteClass(actor, classId)
}
