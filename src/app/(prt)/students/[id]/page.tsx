import { notFound } from 'next/navigation'
import { requireCapability } from '@/lib/auth/require-role'
import { hasScopedPersona, loadPersonaFlags } from '@/lib/permission/personas'
import { loadMenteeDetailPageData } from '@/lib/services/page-data/mentee-detail-page'
import { listMenteeNotes } from '@/lib/services/mentee-notes'
import { getProfileNamesByIds } from '@/lib/services/users'
import { clampPage, parsePageParam, totalPages } from '@/lib/pagination'
import { AlertBanner, BackLink, SectionJumpNav } from '@/lib/ui'
import { EvaluationOverview, MenteeHeader } from './detail-parts'
import { EvaluationPanels, NeedsAttentionPanel, RecentSubmissionsPanel } from './detail-lists'
import { MenteeNotesPanel } from './MenteeNotesPanel'
import { HoursPanel } from './HoursPanel'
import { MenteeDocumentsPanel } from './MenteeDocumentsPanel'
import { MenteeRemindersPanel } from './MenteeRemindersPanel'

const NOTES_PAGE_SIZE = 20

/** A mentee URL carrying the page's OTHER filters plus a notes page, so paging the notes
 *  never resets the evaluation period or class filter above them. */
function notePageHref(
  studentId: string,
  searchParams: { period?: string; classId?: string; sort?: string; hoursMonth?: string } | undefined,
  page: number,
): string {
  const sp = new URLSearchParams()
  if (searchParams?.period) sp.set('period', searchParams.period)
  if (searchParams?.classId) sp.set('classId', searchParams.classId)
  if (searchParams?.sort) sp.set('sort', searchParams.sort)
  if (searchParams?.hoursMonth) sp.set('hoursMonth', searchParams.hoursMonth)
  if (page > 1) sp.set('notePage', String(page))
  const query = sp.toString()
  return query ? `/students/${studentId}?${query}#pastoral-notes` : `/students/${studentId}#pastoral-notes`
}

export default async function MenteePage(props: {
  params: Promise<{ id: string }>
  searchParams?: Promise<{
    period?: string
    classId?: string
    sort?: string
    error?: string
    notePage?: string
    hoursMonth?: string
  }>
}) {
  const searchParams = await props.searchParams
  const params = await props.params
  const me = await requireCapability('viewMentees')
  const data = await loadMenteeDetailPageData(me, params.id, searchParams)
  if (!data) notFound()

  const { isAdmin, hasMentorAuthority, personas } = await loadPersonaFlags(me.id)
  const canViewPastoralNotes = isAdmin || hasScopedPersona(personas, 'mentor', params.id)
  const { classes, submissions, overdue, evaluations } = data.overview
  const hasRemindersPanel = classes.some((c) => data.openableClassIds.includes(c.id))

  // The pastoral record is paged, not a flat newest-N: a mentor writing weekly accumulates
  // a few hundred notes within a few years, and without a pager everything older than the
  // cut would simply not exist as far as this page is concerned. Matches mentee_notes_read RLS
  // (admin or active mentor of this student only; sub_admins do not see/author pastoral notes).
  const requestedNotePage = parsePageParam(searchParams?.notePage)
  const firstNotes = canViewPastoralNotes
    ? await listMenteeNotes(me, params.id, {
        page: requestedNotePage,
        pageSize: NOTES_PAGE_SIZE,
      })
    : { items: [], total: 0 }
  const notePage = clampPage(requestedNotePage, firstNotes.total, NOTES_PAGE_SIZE)
  const notes =
    canViewPastoralNotes && notePage !== requestedNotePage
      ? await listMenteeNotes(me, params.id, { page: notePage, pageSize: NOTES_PAGE_SIZE })
      : firstNotes
  const authorNames = canViewPastoralNotes
    ? await getProfileNamesByIds([
        ...new Set(notes.items.map((n) => n.author_id).filter((x): x is string => Boolean(x))),
      ])
    : new Map<string, string>()

  return (
    <main className="mx-auto max-w-5xl p-4 sm:p-6 lg:p-8">
      <BackLink href="/students">{hasMentorAuthority ? 'Back to mentees' : 'Back to mentoring'}</BackLink>
      {searchParams?.error === '1' && (
        <AlertBanner tone="warning" className="mt-2">
          Couldn&apos;t add that note - please try again.
        </AlertBanner>
      )}
      <MenteeHeader data={data} hasMentorAuthority={hasMentorAuthority} />
      <div className="mt-4">
        <SectionJumpNav
          label="Student sections"
          items={[
            { href: '#hours', label: 'Hours' },
            { href: '#documents', label: 'Documents' },
            ...(hasRemindersPanel ? [{ href: '#reminders', label: 'Reminders' }] : []),
            ...(canViewPastoralNotes ? [{ href: '#pastoral-notes', label: 'Pastoral notes' }] : []),
          ]}
        />
      </div>
      <EvaluationOverview
        studentId={params.id}
        classes={classes}
        evaluations={evaluations}
        searchParams={searchParams}
      />
      <NeedsAttentionPanel overdue={overdue} />
      <EvaluationPanels evaluations={evaluations} />
      <HoursPanel
        me={me}
        studentId={params.id}
        monthParam={searchParams?.hoursMonth}
        carry={{ period: searchParams?.period, classId: searchParams?.classId, sort: searchParams?.sort }}
      />
      <RecentSubmissionsPanel submissions={submissions} />
      <MenteeDocumentsPanel classes={classes} openableClassIds={data.openableClassIds} />
      <MenteeRemindersPanel
        studentId={params.id}
        studentName={data.name}
        classes={classes}
        openableClassIds={data.openableClassIds}
      />
      {canViewPastoralNotes && (
        <MenteeNotesPanel
          studentId={params.id}
          notes={notes.items}
          authorNames={authorNames}
          page={notePage}
          totalPages={totalPages(notes.total, NOTES_PAGE_SIZE)}
          total={notes.total}
          hrefFor={(p) => notePageHref(params.id, searchParams, p)}
        />
      )}
    </main>
  )
}
