import type { Profile } from '@/lib/auth/profile'
import { clampPage, parsePageParam, totalPages } from '@/lib/pagination'
import { canManageClass, canWriteClass } from '@/lib/permission'
import { loadPersonaFlags } from '@/lib/permission/personas'
import { getActorContext } from '@/lib/session/actor-context'
import { listAnnouncementsForClassPage, type Announcement } from '@/lib/services/announcements'
import { listCommentsForEntities, type Comment } from '@/lib/services/comments'
import { listAttachmentsForOwners } from '@/lib/services/attachments/read'
import type { AttachmentView } from '@/lib/attachments/view'

const STREAM_PAGE_SIZE = 10
const ARCHIVED_PAGE_SIZE = 20

type ClassStreamSearchParams = { streamPage?: string; streamQ?: string }

type ClassStreamViewData = {
  canManage: boolean
  canWrite: boolean
  canManageContent: boolean
  isAdmin: boolean
  isArchived: boolean
  streamPage: number
  streamQ?: string
  streamTotal: number
  streamTotalPages: number
  activeAnnouncements: Announcement[]
  archivedAnnouncements: Announcement[]
  commentsByAnnouncement: Map<string, Comment[]>
  // Custodial attachments (files the academy keeps) for the posts on this page,
  // grouped by announcement id - loaded in one query to avoid an N+1 in render.
  attachmentsByAnnouncement: Map<string, AttachmentView[]>
  // The server render clock, so the page's scheduled/expired badges read one
  // instant from here instead of calling the impure Date.now() during render.
  nowMs: number
}

export function classStreamPageUrl(page: number, search?: string): string {
  const sp = new URLSearchParams()
  if (page > 1) sp.set('streamPage', String(page))
  if (search) sp.set('streamQ', search)
  const query = sp.toString()
  return query ? `?${query}` : '?'
}

function canManageAnnouncement(
  canManage: boolean,
  isAdmin: boolean,
  courseId: string,
  classId: string | null,
): boolean {
  return canManage && (isAdmin || classId === courseId)
}

export async function loadClassStreamViewData(
  me: Profile,
  course: { id: string; name: string; status: 'active' | 'archived' },
  searchParams?: ClassStreamSearchParams,
): Promise<ClassStreamViewData> {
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
  const streamPage = parsePageParam(searchParams?.streamPage)
  const streamQ = searchParams?.streamQ?.trim() || undefined

  const [activePage, archivedPage] = await Promise.all([
    listAnnouncementsForClassPage(course.id, {
      page: streamPage,
      pageSize: STREAM_PAGE_SIZE,
      status: 'active',
      search: streamQ,
    }),
    canWrite
      ? listAnnouncementsForClassPage(course.id, { page: 1, pageSize: ARCHIVED_PAGE_SIZE, status: 'archived' })
      : Promise.resolve({ items: [], total: 0 }),
  ])

  // An out-of-range ?streamPage= (stale/shared/hand-edited URL) would otherwise show
  // a blank posts list with no empty-state and no pager. Clamp to the last real page
  // and refetch so the user lands on content with a working pager instead.
  const streamTotalPages = totalPages(activePage.total, STREAM_PAGE_SIZE)
  // clampPage, not a hand-rolled Math.min: the shared helper is where this rule lives, and
  // it also guards the lower bound (a `?page=0` or a negative).
  const effStreamPage = clampPage(streamPage, activePage.total, STREAM_PAGE_SIZE)
  const active =
    effStreamPage === streamPage
      ? activePage
      : await listAnnouncementsForClassPage(course.id, {
          page: effStreamPage,
          pageSize: STREAM_PAGE_SIZE,
          status: 'active',
          search: streamQ,
        })

  // A student sees a post only once published and before expiry. RLS enforces
  // this in prod (0046); this app-layer filter also covers mock mode (no RLS) and
  // keeps the domain honest. Managers keep every post (the card badges scheduled /
  // expired ones) so they can review + schedule ahead.
  const nowMs = Date.now()
  const isLive = (a: Announcement) =>
    (!a.publish_at || Date.parse(a.publish_at) <= nowMs) && (!a.expires_at || Date.parse(a.expires_at) > nowMs)
  const activeAnnouncements = canManage ? active.items : active.items.filter(isLive)
  const archivedAnnouncements = archivedPage.items.filter((a) =>
    canManageAnnouncement(canWrite, isAdmin, course.id, a.class_id),
  )
  // Every visible post is threadable (announcements are the 4th comment entity):
  // load the threads for the posts on this page. Archived posts stay thread-less.
  // Custodial attachments load alongside, both keyed by the same post ids.
  const postIds = activeAnnouncements.map((a) => a.id)
  const [commentsByAnnouncement, attachmentsByAnnouncement] = await Promise.all([
    listCommentsForEntities('announcement', postIds),
    listAttachmentsForOwners('announcement', postIds),
  ])

  return {
    canManage,
    canWrite,
    canManageContent,
    isAdmin,
    isArchived,
    streamPage: effStreamPage,
    streamQ,
    streamTotal: active.total,
    streamTotalPages,
    activeAnnouncements,
    archivedAnnouncements,
    commentsByAnnouncement,
    attachmentsByAnnouncement,
    nowMs,
  }
}
