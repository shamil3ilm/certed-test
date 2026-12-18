import Link from 'next/link'
import { listAssignments } from '@/lib/services/assignments'
import { listClassesByIds } from '@/lib/services/classes'
import { resolveClassLabels } from '@/lib/services/classes/class-labels'
import { getInstituteTimeZone } from '@/lib/services/finance/org-settings'
import { todayInZone } from '@/lib/time/format'
import { zonedDayStartMs } from '@/lib/time/expand-slots'
import { ACADEMY_WIDE_LABEL, Panel } from '@/lib/ui'
import { ASSESSMENT_TYPES } from '@/lib/assignments/types'
import { getActorContext } from '@/lib/session/actor-context'
import { LocalTime } from '../LocalTime'
import { WIDGET_CTA_LINK, WIDGET_ROW_STACK } from './widget-shared'

const EXAM_LIMIT = 5

/**
 * Upcoming exams on the dashboard: assignments of type 'exam' dated today or later,
 * soonest first, scoped by RLS to the viewer's classes. Exams are typed assignments
 * (migration 0071), so this reads the assignments table - NOT the legacy
 * calendar_events 'exam' kind, which is no longer created. Past exams are excluded
 * by `dueFrom: start-of-today`.
 */
export async function UpcomingExamsWidget() {
  const tz = await getInstituteTimeZone()
  const fromIso = new Date(zonedDayStartMs(todayInZone(tz), tz)).toISOString()
  const exams = (
    await listAssignments({
      types: [...ASSESSMENT_TYPES],
      activeOnly: true,
      dueFrom: fromIso,
    })
  ).slice(0, EXAM_LIMIT)

  if (exams.length === 0) {
    return (
      <Panel title="Upcoming exams">
        <p className="text-sm text-slate-600">No upcoming exams.</p>
      </Panel>
    )
  }

  const actorCtx = await getActorContext().catch(() => null)
  const canViewGrading = actorCtx?.capabilities.allowed.has('viewGrading') ?? false

  // Resolve the class/subject name for the (few) exams in one batched query - no N+1.
  const classIds = [...new Set(exams.map((exam) => exam.class_id))]
  const classes = classIds.length ? await listClassesByIds(classIds) : []
  // "Student - Subject", live: exams from many students share this tile, so the student has to be
  // named - from the student record, not the name stored when the class was created. A handful
  // of exams, so a bounded lookup.
  const classNameById = await resolveClassLabels(classes, 'student-subject')

  return (
    <Panel title="Upcoming exams">
      <ul className="space-y-2 text-sm">
        {exams.map((exam) => (
          <li key={exam.id}>
            <Link
              href={
                canViewGrading
                  ? `/assignments/${exam.id}`
                  : `/classroom/${exam.class_id}/classwork#assignment-${exam.id}`
              }
              className={WIDGET_ROW_STACK}
            >
              <span className="w-full truncate font-medium" title={exam.title}>
                {exam.title}
              </span>
              <span className="shrink-0 text-xs text-slate-600">
                {/* Viewer zone, via the shared component - this tile sits beside "Due work",
                    which renders the same kind of instant through LocalTime. Formatting one
                    in the institute zone and the other in the viewer's showed the same exam
                    at two times, and a different DAY for a GCC viewer near midnight. */}
                <LocalTime iso={exam.due_date} />
              </span>
            </Link>
            <p className="mt-0.5 truncate text-xs text-slate-600">
              {classNameById.get(exam.class_id) ?? ACADEMY_WIDE_LABEL}
            </p>
          </li>
        ))}
      </ul>
      <Link href="/calendar" className={WIDGET_CTA_LINK}>
        Open calendar &rarr;
      </Link>
    </Panel>
  )
}
