import { notFound } from 'next/navigation'
import { requireCapability } from '@/lib/auth/require-role'
import { loadAssignmentDetailPageData } from '@/lib/services/page-data/assignment-detail-page'
import { CommentThread } from '../../CommentThread'
import { LocalTime } from '../../LocalTime'
import {
  Avatar,
  Badge,
  BackLink,
  Card,
  EmptyState,
  ExternalActionLink,
  PageHeader,
  statusLabel,
  submissionLabel,
  submissionTone,
} from '@/lib/ui'
import { GradeForm } from '../GradeForm'
import { ResultGradeForm } from '../ResultGradeForm'
import { isMarksOptional } from '../classwork-types'
import { AttachmentList } from '../../AttachmentList'
import { safeExternalHref } from '@/lib/validation/url'

export default async function AssignmentDetail(props: { params: Promise<{ id: string }> }) {
  const params = await props.params
  const me = await requireCapability('viewGrading')
  const data = await loadAssignmentDetailPageData(me, params.id)
  if (!data) notFound()

  return (
    <main className="mx-auto max-w-3xl p-4 sm:p-6 lg:p-8">
      <BackLink href={`/classroom/${data.assignment.class_id}/classwork`}>
        Back to {data.course?.name ?? 'class'} - Classwork
      </BackLink>
      <PageHeader
        title={data.assignment.title}
        description={
          <>
            {data.expectsSubmission ? 'Due ' : 'On '}
            <LocalTime iso={data.assignment.due_date} />
            {' - '}
            {data.expectsSubmission ? `${data.submissions.length} submission(s)` : `${data.roster.length} student(s)`}
            {data.assignment.max_marks != null && <> - out of {Number(data.assignment.max_marks)}</>}
          </>
        }
      />

      {!data.expectsSubmission && (
        <div className="mt-6 space-y-4">
          {data.roster.length === 0 && <EmptyState>No student enrolled yet.</EmptyState>}
          {data.roster.map((entry) => (
            <Card key={entry.studentId} className="p-4">
              <div className="flex items-center gap-3">
                <Avatar name={entry.studentName} role="student" />
                <div>
                  <p className="font-medium text-slate-900">{entry.studentName}</p>
                  <p className="text-xs text-slate-600">
                    {entry.submission?.score != null
                      ? `Marked - ${Number(entry.submission.score)}${data.assignment.max_marks != null ? `/${Number(data.assignment.max_marks)}` : ''}`
                      : 'Not yet marked'}
                  </p>
                </div>
              </div>
              <ResultGradeForm
                assignmentId={data.assignment.id}
                studentId={entry.studentId}
                maxMarks={data.assignment.max_marks}
                marksOptional={isMarksOptional(data.assignment.type)}
                score={entry.submission?.score ?? null}
                feedback={entry.submission?.feedback ?? null}
              />
            </Card>
          ))}
        </div>
      )}

      <div className={data.expectsSubmission ? 'mt-6 space-y-4' : 'hidden'}>
        {data.submissions.length === 0 && <EmptyState>No submissions yet.</EmptyState>}

        {data.submissions.map((submission) => (
          <Card key={submission.id} id={`sub-${submission.id}`} className="scroll-mt-24 p-4 transition hover:shadow">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <Avatar name={data.names.get(submission.student_id) ?? '?'} role="student" />
                <div>
                  <p className="font-medium text-slate-900">
                    {data.names.get(submission.student_id) ?? submission.student_id}
                  </p>
                  <p className="text-xs text-slate-600">
                    Submitted <LocalTime iso={submission.submitted_at} />
                    {' - '}
                    <Badge tone={submissionTone(submission.status)}>{submissionLabel(submission.status)}</Badge>
                    {/* The delivery status (on time / late) does not change when a mark is
                        recorded, so on its own it leaves a graded submission still reading
                        "Submitted". Add the marking state alongside it - keeping the late
                        signal, which stays relevant after grading. */}
                    {submission.score != null && submission.graded_at != null && (
                      <>
                        {' '}
                        <Badge tone="primary">Graded</Badge>
                      </>
                    )}
                  </p>
                </div>
              </div>
              {submission.drive_link && submission.drive_link !== '#' && (
                <ExternalActionLink
                  href={submission.drive_link}
                  className="inline-flex max-w-[14rem] items-center gap-1"
                  title={submission.file_name ?? undefined}
                >
                  <span className="truncate">{submission.file_name ?? 'Open in Drive'}</span>
                  <span aria-hidden>{'->'}</span>
                </ExternalActionLink>
              )}
            </div>

            {(data.attachmentsBySub.get(submission.id)?.length ?? 0) > 0 && (
              <div className="mt-2">
                <p className="mb-1 text-xs font-medium text-slate-600">Uploaded files</p>
                <AttachmentList attachments={data.attachmentsBySub.get(submission.id)!} />
              </div>
            )}

            <GradeForm
              submissionId={submission.id}
              assignmentId={data.assignment.id}
              maxMarks={data.assignment.max_marks}
              marksOptional={isMarksOptional(data.assignment.type)}
              score={submission.score}
              feedback={submission.feedback}
            />

            {(data.historyByStudent.get(submission.student_id)?.length ?? 0) > 0 && (
              <details className="mt-3 rounded-lg border border-slate-100 bg-slate-50/60 px-3 py-2 text-xs">
                <summary className="cursor-pointer font-medium text-slate-600">
                  {data.historyByStudent.get(submission.student_id)!.length} previous version
                  {data.historyByStudent.get(submission.student_id)!.length > 1 ? 's' : ''} (replaced)
                </summary>
                <ul className="mt-2 space-y-1">
                  {data.historyByStudent.get(submission.student_id)!.map((prior) => (
                    <li key={prior.id} className="flex items-center justify-between gap-2">
                      <span className="text-slate-600">
                        Submitted <LocalTime iso={prior.submitted_at} /> - {statusLabel(prior.status)}
                      </span>
                      {safeExternalHref(prior.drive_link) && (
                        <a
                          href={safeExternalHref(prior.drive_link)!}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="max-w-[12rem] truncate font-medium text-primary hover:underline"
                          title={prior.file_name ?? undefined}
                        >
                          {prior.file_name ?? 'Open'} {'->'}
                        </a>
                      )}
                      {(data.attachmentsBySub.get(prior.id)?.length ?? 0) > 0 && (
                        <span className="flex items-center gap-2">
                          {data.attachmentsBySub.get(prior.id)!.map((att) => (
                            <a
                              key={att.id}
                              href={`/api/attachments/${att.id}/download`}
                              className="font-medium text-primary hover:underline"
                              title={att.filename}
                            >
                              Download {att.filename}
                            </a>
                          ))}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </details>
            )}

            <CommentThread
              entityType="submission"
              entityId={submission.id}
              me={{ id: me.id, role: me.role }}
              initialComments={data.commentsBySub.get(submission.id) ?? []}
            />
          </Card>
        ))}
      </div>
    </main>
  )
}
