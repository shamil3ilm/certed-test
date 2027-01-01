import type { Profile } from '@/lib/auth/profile'
import { canManageClass, canWriteClass } from '@/lib/permission'
import { loadPersonaFlags } from '@/lib/permission/personas'
import { getActorContext } from '@/lib/session/actor-context'
import { listCommentsForEntities, type Comment } from '@/lib/services/comments'
import { listMeetLinks, type MeetLink } from '@/lib/services/meet-links'
import { withClassLabels } from '@/lib/services/classes/class-labels'

type ClassMeetViewData = {
  canManage: boolean
  canWrite: boolean
  canManageContent: boolean
  isAdmin: boolean
  isArchived: boolean
  meetLinks: MeetLink[]
  archivedMeetLinks: MeetLink[]
  commentsByMeet: Map<string, Comment[]>
  classList: { id: string; name: string }[]
}

/** Meeting links for a single class - its own tab now, so it loads independently
 *  of the announcement stream instead of riding along on the stream loader. */
export async function loadClassMeetViewData(
  me: Profile,
  course: { id: string; name: string; status: 'active' | 'archived'; subject_id: string | null },
): Promise<ClassMeetViewData> {
  let hasManageContent = true
  try {
    const actor = await getActorContext()
    if (actor.profile?.id === me.id) hasManageContent = actor.capabilities.allowed.has('manageClassContent')
  } catch {
    // Non-request context (e.g. unit tests)
  }
  const [{ isAdmin }, canManage] = await Promise.all([loadPersonaFlags(me.id), canManageClass(me, course.id)])
  const canWrite = canManage ? await canWriteClass(me, course.id) : false
  const isArchived = course.status === 'archived'
  const canManageContent = canWrite && !isArchived && hasManageContent

  const allMeetLinks = await listMeetLinks(course.id, canManage)
  const meetLinks = allMeetLinks.filter((m) => m.active)
  const archivedMeetLinks = canWrite
    ? allMeetLinks.filter((m) => !m.active && (isAdmin || m.class_id === course.id))
    : []
  const commentsByMeet = await listCommentsForEntities(
    'meet',
    meetLinks.map((m) => m.id),
  )

  return {
    canManage,
    canWrite,
    canManageContent,
    isAdmin,
    isArchived,
    meetLinks,
    archivedMeetLinks,
    commentsByMeet,
    // The meet form's class option reads the live "Student - Subject", as the calendar's does, not
    // the name stored when the class was created.
    classList: (await withClassLabels([course], 'student-subject')).map((c) => ({ id: c.id, name: c.name })),
  }
}
