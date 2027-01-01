import { clampPage, parsePageParam, totalPages } from '@/lib/pagination'
import { withClassLabels } from '@/lib/services/classes/class-labels'
import { getActorContext } from '@/lib/session/actor-context'
import type { Profile } from '@/lib/auth/profile'
import { canManageClass } from '@/lib/permission'
import { canWriteClass } from '@/lib/permission/class-write'
import { canDocument } from '@/lib/permission/documents'
import { loadPersonaFlags } from '@/lib/permission/personas'
import { ASSIGNMENT_TYPES, listAssignmentPage, type Assignment, type AssignmentType } from '@/lib/services/assignments'
import { listCommentsForEntities, type Comment } from '@/lib/services/comments'
import {
  listResourcesPage,
  listVersionsForDocuments,
  type Document,
  type DocumentVersion,
} from '@/lib/services/resources'
import { listMyActiveSubmissions, listMySupersededSubmissions, type Submission } from '@/lib/services/submissions'
import { DOCUMENT_CATEGORY_VALUES, isDocumentCategory, type DocumentCategory } from '@/lib/documents/categories'

// A class's document library is bounded (small academy), so we load the whole
// active set for the class in one query and group it into the four sections in
// memory. Filters/sort still run SQL-side. Global cross-class search + paging
// lives on the separate Documents page.
const CLASS_DOCS_CAP = 500
const ARCHIVED_PAGE_SIZE = 50
const ASSIGNMENTS_PAGE_SIZE = 20

type ClassworkSearchParams = {
  q?: string
  cat?: string
  subj?: string
  from?: string
  to?: string
  sort?: string
  error?: string
  aPage?: string
  aType?: string
}

type ClassworkAssignmentView = {
  assignment: Assignment
  submission: Submission | undefined
  submissionComments: Comment[]
  submissionHistory: Submission[]
  deadlineClosed: boolean
}

type ClassworkDocumentView = {
  document: Document
  comments: Comment[]
  versions: DocumentVersion[]
  /** Whether THIS reader may edit / remove THIS document (canDocument): an admin or
   *  class mentor supersedes over any class document; a tutor only what they uploaded. */
  canEdit: boolean
  canDelete: boolean
}

export type DocumentFilterState = {
  q: string
  category: DocumentCategory | ''
  subject: string
  from: string
  to: string
  sort: 'latest' | 'oldest'
}

type ClassworkPageData = {
  canManage: boolean
  canManageContent: boolean
  canViewSubmissions: boolean
  isStudent: boolean
  isArchived: boolean
  now: number
  classList: { id: string; name: string }[]
  filters: DocumentFilterState
  hasActiveFilters: boolean
  documentsByCategory: Record<DocumentCategory, ClassworkDocumentView[]>
  documentTotal: number
  documentsTruncated: boolean
  documentsShown: number
  assignmentViews: ClassworkAssignmentView[]
  assignmentPage: number
  assignmentTotal: number
  assignmentTotalPages: number
  assignmentType: AssignmentType | ''
  archivedDocuments: Document[]
  archivedDocumentEditableIds: string[]
}

/** The whole of the Classwork URL state: the document filters AND the assignment list's
 *  own page and type. One type, because one URL carries both. */
export type ClassworkUrlState = {
  filters: DocumentFilterState
  assignmentType: AssignmentType | ''
  assignmentPage: number
}

/**
 * The query string for a Classwork state, as ordered key/value pairs.
 *
 * This is the SINGLE enumeration of the page's URL keys. The link builder and the hidden
 * form fields both derive from it, and `parseClassworkState` reads the same keys back -
 * so a new filter cannot be half-added, serialized in links but dropped by the forms.
 * Default values are omitted, keeping a plain first page free of noise.
 */
export function classworkParams(state: ClassworkUrlState): Array<[key: string, value: string]> {
  const f = state.filters
  const out: Array<[string, string]> = []
  if (f.q) out.push(['q', f.q])
  if (f.category) out.push(['cat', f.category])
  if (f.subject) out.push(['subj', f.subject])
  if (f.from) out.push(['from', f.from])
  if (f.to) out.push(['to', f.to])
  if (f.sort === 'oldest') out.push(['sort', 'oldest'])
  if (state.assignmentType) out.push(['aType', state.assignmentType])
  if (state.assignmentPage > 1) out.push(['aPage', String(state.assignmentPage)])
  return out
}

/** Which section owns each key - so each GET form can carry the OTHER section's state. */
export const DOCUMENT_PARAM_KEYS = ['q', 'cat', 'subj', 'from', 'to', 'sort'] as const
export const ASSIGNMENT_PARAM_KEYS = ['aType', 'aPage'] as const

/**
 * Builds a Classwork URL from the CURRENT state, changing only the keys in `patch`
 * (an empty string, or page 1, clears a key).
 *
 * Assignments and Documents share one URL, so a link that rebuilds the query from only its
 * own keys silently discards the other section's. That is what the assignment pager did:
 * a reader who had searched the documents lost the search by turning to page 2.
 *
 * `section` appends the anchor, so a link from the assignments pager returns the reader to
 * the assignments rather than the top of the page.
 */
export function classworkUrl(
  current: ClassworkUrlState,
  patch: Partial<DocumentFilterState> & Partial<Omit<ClassworkUrlState, 'filters'>>,
  section?: 'assignments' | 'materials',
): string {
  const { assignmentType, assignmentPage, ...filterPatch } = patch
  const next: ClassworkUrlState = {
    filters: { ...current.filters, ...filterPatch },
    assignmentType: assignmentType !== undefined ? assignmentType : current.assignmentType,
    assignmentPage: assignmentPage !== undefined ? assignmentPage : current.assignmentPage,
  }
  const query = new URLSearchParams(classworkParams(next)).toString()
  return (query ? `?${query}` : '?') + (section ? `#${section}` : '')
}

/**
 * Read a Classwork state back out of the URL - the inverse of `classworkParams`, and the
 * one the page itself uses, so the round-trip test exercises the real parser rather than a
 * copy that could agree with the builder while the page disagrees with both.
 */
export function parseClassworkState(searchParams?: ClassworkSearchParams): ClassworkUrlState {
  return {
    filters: {
      q: searchParams?.q?.trim() ?? '',
      category: isDocumentCategory(searchParams?.cat ?? '') ? (searchParams!.cat as DocumentCategory) : '',
      subject: searchParams?.subj?.trim() ?? '',
      from: searchParams?.from ?? '',
      to: searchParams?.to ?? '',
      sort: searchParams?.sort === 'oldest' ? 'oldest' : 'latest',
    },
    // Unknown values are dropped rather than forwarded, so a stale URL shows every kind
    // instead of an empty section.
    assignmentType: ASSIGNMENT_TYPES.includes(searchParams?.aType as AssignmentType)
      ? (searchParams?.aType as AssignmentType)
      : '',
    assignmentPage: parsePageParam(searchParams?.aPage),
  }
}

function isoOrUndefined(day: string | undefined, endOfDay = false): string | undefined {
  if (!day) return undefined
  const parsed = new Date(`${day}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}Z`)
  return Number.isNaN(parsed.getTime()) ? undefined : parsed.toISOString()
}

/** Loads and shapes the classwork page so the page only renders forms + lists. */
export async function loadClassworkPageData(
  me: Profile,
  course: { id: string; name: string; status: 'active' | 'archived'; subject_id: string | null },
  searchParams?: ClassworkSearchParams,
): Promise<ClassworkPageData> {
  let canViewGrading = false
  let hasManageContent = true
  try {
    const actor = await getActorContext()
    if (actor.profile?.id === me.id) {
      canViewGrading = actor.capabilities.allowed.has('viewGrading')
      hasManageContent = actor.capabilities.allowed.has('manageClassContent')
    }
  } catch {
    // Non-request context (e.g. tests)
  }
  const [{ isStudent }, canManage, canWrite] = await Promise.all([
    loadPersonaFlags(me.id),
    canManageClass(me, course.id),
    canWriteClass(me, course.id),
  ])
  const isArchived = course.status === 'archived'
  const canManageContent = canWrite && !isArchived && hasManageContent
  const canViewSubmissions = canViewGrading && canWrite
  // The assignment and upload forms' class option reads the live "Student - Subject", as the
  // calendar's does, not the name stored when the class was created.
  const classList = (await withClassLabels([course], 'student-subject')).map((c) => ({ id: c.id, name: c.name }))

  const urlState = parseClassworkState(searchParams)
  const filters = urlState.filters
  const requestedAssignmentPage = urlState.assignmentPage
  const assignmentType = urlState.assignmentType || undefined
  const hasActiveFilters = Boolean(
    filters.q || filters.category || filters.subject || filters.from || filters.to || filters.sort === 'oldest',
  )

  // Submissions FIRST: they decide which non-active assignments this student may still
  // see, and that rule has to reach the query rather than being applied to fetched rows -
  // the list is paged, so a post-filter would leave the count describing a different set.
  const [mySubs, myPriorSubs] = await Promise.all([
    isStudent ? listMyActiveSubmissions(me.id) : Promise.resolve([]),
    isStudent ? listMySupersededSubmissions(me.id) : Promise.resolve([]),
  ])
  const submittedAssignmentIds = [...new Set([...mySubs, ...myPriorSubs].map((s) => s.assignment_id))]

  const [docsPage, archivedPage, assignmentPage] = await Promise.all([
    listResourcesPage(course.id, {
      page: 1,
      pageSize: CLASS_DOCS_CAP,
      status: 'active',
      search: filters.q || undefined,
      category: filters.category || undefined,
      subject: filters.subject || undefined,
      dateFrom: isoOrUndefined(filters.from),
      dateTo: isoOrUndefined(filters.to, true),
      sort: filters.sort,
    }),
    canManage
      ? listResourcesPage(course.id, { page: 1, pageSize: ARCHIVED_PAGE_SIZE, status: 'archived' })
      : Promise.resolve({ items: [], total: 0 }),
    // A manager sees the class's whole assignment history; a student sees what is still
    // active plus anything they have submitted to. Paged either way - this was every
    // assignment ever set for the class, rendered without a pager.
    listAssignmentPage(
      course.id,
      { page: requestedAssignmentPage, pageSize: ASSIGNMENTS_PAGE_SIZE },
      canManage ? undefined : { activeOnly: true, alsoIds: submittedAssignmentIds },
      assignmentType,
    ),
  ])

  const subByAssignment = new Map(mySubs.map((s) => [s.assignment_id, s]))
  const historyByAssignment = new Map<string, Submission[]>()
  for (const prior of myPriorSubs) {
    const list = historyByAssignment.get(prior.assignment_id) ?? []
    list.push(prior)
    historyByAssignment.set(prior.assignment_id, list)
  }
  // Fold an out-of-range ?aPage back onto the last real page - a bookmark from when the
  // class had more assignments would otherwise render an empty section.
  const assignmentPageNo = clampPage(requestedAssignmentPage, assignmentPage.total, ASSIGNMENTS_PAGE_SIZE)
  const assignmentsOnPage =
    assignmentPageNo === requestedAssignmentPage
      ? assignmentPage
      : await listAssignmentPage(
          course.id,
          { page: assignmentPageNo, pageSize: ASSIGNMENTS_PAGE_SIZE },
          canManage ? undefined : { activeOnly: true, alsoIds: submittedAssignmentIds },
          assignmentType,
        )

  // No post-filter: the visibility rule went into the query above, so what came back IS
  // what may be shown and the total counts the same set.
  const visibleAssignments = assignmentsOnPage.items

  const docIds = docsPage.items.map((d) => d.id)
  const [commentsBySub, docComments, versionsByDoc] = await Promise.all([
    isStudent
      ? listCommentsForEntities(
          'submission',
          mySubs.map((s) => s.id),
        )
      : Promise.resolve(new Map<string, Comment[]>()),
    listCommentsForEntities('resource', docIds),
    listVersionsForDocuments(docIds),
  ])

  // Edit and remove are decided per document, by the same rule the write paths enforce, so a
  // card never offers a control the reader cannot use. Readers who cannot manage content in
  // this class hold neither right, so they skip the checks.
  const rights = new Map<string, { canEdit: boolean; canDelete: boolean }>()
  if (canManageContent) {
    const checked = await Promise.all(
      docsPage.items.map(async (document) => {
        const [canEdit, canDelete] = await Promise.all([
          canDocument(me, 'edit', document),
          canDocument(me, 'delete', document),
        ])
        return [document.id, { canEdit, canDelete }] as const
      }),
    )
    for (const [id, r] of checked) rights.set(id, r)
  }

  const documentsByCategory = Object.fromEntries(
    DOCUMENT_CATEGORY_VALUES.map((c) => [c, [] as ClassworkDocumentView[]]),
  ) as Record<DocumentCategory, ClassworkDocumentView[]>
  for (const document of docsPage.items) {
    documentsByCategory[document.category].push({
      document,
      comments: docComments.get(document.id) ?? [],
      versions: versionsByDoc.get(document.id) ?? [],
      canEdit: rights.get(document.id)?.canEdit ?? false,
      canDelete: rights.get(document.id)?.canDelete ?? false,
    })
  }

  const nowMs = Date.now()
  const archivedEditable = new Set<string>()
  if (canManageContent && archivedPage.items.length > 0) {
    const checkedArchived = await Promise.all(
      archivedPage.items.map(async (document) => [document.id, await canDocument(me, 'edit', document)] as const),
    )
    for (const [id, ok] of checkedArchived) {
      if (ok) archivedEditable.add(id)
    }
  }

  return {
    canManage,
    canManageContent,
    canViewSubmissions,
    isStudent,
    isArchived,
    now: nowMs,
    classList,
    filters,
    hasActiveFilters,
    documentsByCategory,
    // The QUERY's count, not the page length. Reporting items.length made a class with
    // more materials than CLASS_DOCS_CAP claim it had exactly the cap - a wrong number
    // rather than a short list, and the one thing Page<T> exists to prevent.
    documentTotal: docsPage.total,
    // The materials view groups by category, so it cannot page without splitting a
    // category across pages. It stays a capped read - but a STATED one: the reader is told
    // when there is more, and the filters that narrow it are directly above.
    documentsTruncated: docsPage.total > docsPage.items.length,
    documentsShown: docsPage.items.length,
    assignmentPage: assignmentPageNo,
    assignmentTotal: assignmentsOnPage.total,
    assignmentTotalPages: totalPages(assignmentsOnPage.total, ASSIGNMENTS_PAGE_SIZE),
    assignmentType: assignmentType ?? '',
    assignmentViews: visibleAssignments.map((assignment) => {
      const submission = subByAssignment.get(assignment.id)
      return {
        assignment,
        submission,
        submissionComments: submission ? (commentsBySub.get(submission.id) ?? []) : [],
        submissionHistory: historyByAssignment.get(assignment.id) ?? [],
        deadlineClosed: assignment.enforce_deadline && Date.parse(assignment.due_date) < nowMs,
      }
    }),
    archivedDocuments: archivedPage.items,
    archivedDocumentEditableIds: [...archivedEditable],
  }
}
