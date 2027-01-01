import type { Profile } from '@/lib/auth/profile'
import { isActiveClassTutor } from '@/lib/data/class-membership'
import { loadPersonaFlags } from '@/lib/permission/personas'
import { teachesClass, teachesClassWrite } from '@/lib/auth/class-scope'
import { mentorAuthorityClassIds } from './class'

/**
 * App-layer mirror of the Postgres `teaches_class_write` RLS scope function (0129) --
 * the WRITE scope that class-scoped write policies (resources, assignments, announcements,
 * meet links, grading/submissions, calendar/timetable deletes, session deletes, enrollments)
 * gate on. Calling the SAME SECURITY DEFINER function via RPC keeps app guards and RLS in
 * step: admin or sub_admin may write any class; a tutor a class they teach; a mentor a class
 * holding an actively mentored enrolled student; a global (null class_id) write is admin-only.
 */
export async function canWriteClass(profile: Profile, classId: string | null): Promise<boolean> {
  const { isAdmin, isSubAdmin, isClassAdmin, isTutor, hasMentorAuthority } = await loadPersonaFlags(profile.id)
  if (isAdmin) return true
  if (classId == null) return false
  // A sub_admin manages classes academy-wide only while manageClasses is active. When a deny
  // override removes manageClasses (`isClassAdmin === false`), do NOT call `teachesClassWrite`
  // RPC (which blindly grants `is_active_sub_admin()`); fall back to explicit class membership.
  if (isSubAdmin) {
    if (isClassAdmin) return true
    const [teaches, mentors] = await Promise.all([
      isTutor ? isActiveClassTutor(profile.id, classId) : Promise.resolve(false),
      hasMentorAuthority ? mentorAuthorityClassIds(profile.id).then((ids) => ids.has(classId)) : Promise.resolve(false),
    ])
    return teaches || mentors
  }
  return teachesClassWrite(classId)
}

/**
 * Calendar/timetable WRITE scope: admin, sub_admin (with manageClasses), a tutor of the class,
 * OR a mentor of a student enrolled in it. Mirrors `teaches_class` while honoring capability
 * deny overrides on `sub_admin`. A global (null class) write is admin-only.
 */
export async function canWriteCalendar(profile: Profile, classId: string | null): Promise<boolean> {
  const { isAdmin, isSubAdmin, isClassAdmin, isTutor, hasMentorAuthority } = await loadPersonaFlags(profile.id)
  if (isAdmin) return true
  if (classId == null) return false
  if (isSubAdmin) {
    if (isClassAdmin) return true
    const [teaches, mentors] = await Promise.all([
      isTutor ? isActiveClassTutor(profile.id, classId) : Promise.resolve(false),
      hasMentorAuthority ? mentorAuthorityClassIds(profile.id).then((ids) => ids.has(classId)) : Promise.resolve(false),
    ])
    return teaches || mentors
  }
  return teachesClass(classId)
}
