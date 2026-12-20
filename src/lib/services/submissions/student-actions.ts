import 'server-only'
import type { Profile } from '@/lib/auth/profile'
import { getAssignment, type Assignment } from '@/lib/services/assignments'
import { notifyClassRoleBestEffort } from '@/lib/services/notifications'
import { PermissionError, NotFoundError, ValidationError } from '@/lib/errors'
import { submissionInputSchema } from '@/lib/assignments/submit-schema'
import {
  callEnsureSubmissionForStudent,
  callReplaceOwnSubmission,
  markInactiveForStudent,
} from '@/lib/data/submissions'
import { validateUuidField } from '@/lib/validation/id'
import { getSubmission, type Submission } from './queries'

/** What a STUDENT does with their own work: submit/resubmit, and withdraw while
 *  it is still ungraded. Tutor marking lives in ./grading. */

export type RecordSubmissionInput = {
  assignment_id: string
  drive_link: string | null
  file_name?: string | null
}

export type RecordSubmissionActionInput = {
  assignment_id?: FormDataEntryValue | null
  url?: FormDataEntryValue | null
  file_name?: FormDataEntryValue | null
}

export function validateRecordSubmissionInput(input: RecordSubmissionActionInput): RecordSubmissionInput {
  const parsed = submissionInputSchema.safeParse({
    assignment_id: String(input.assignment_id ?? ''),
    url: String(input.url ?? ''),
    file_name: input.file_name ? String(input.file_name) : undefined,
  })
  if (!parsed.success) {
    throw new ValidationError('Please paste a valid link')
  }
  return {
    assignment_id: parsed.data.assignment_id,
    drive_link: parsed.data.url,
    file_name: parsed.data.file_name ?? null,
  }
}

function mapReplaceSubmissionError(message: string): Error {
  switch (message) {
    case 'submission_already_graded':
      return new ValidationError('This work has been graded - ask your tutor to reopen it before resubmitting.')
    // The DB-level backstop (0067) for a hard deadline - fires when a direct RPC call
    // races past the app-side check, or comes straight from PostgREST.
    case 'deadline_passed':
      return new ValidationError('This assignment is closed - its deadline has passed.')
    case 'assignment_not_found':
      return new NotFoundError('Assignment not found')
    case 'not_enrolled':
    case 'actor_not_active':
      return new PermissionError('Not allowed to submit this assignment.')
    default:
      return new Error(`submissions.record: ${message}`)
  }
}

/**
 * Records a submission, superseding any prior active one (kept as history).
 * RLS (enrolled + own) is the enforcement here, not canManageClass - this is
 * a student submitting their own work.
 */
export async function recordSubmission(actor: Profile, input: RecordSubmissionInput): Promise<Submission> {
  const assignment = await getAssignment(input.assignment_id)
  if (!assignment || assignment.status !== 'active') throw new NotFoundError('Assignment not found')
  if (assignment.expects_submission === false) {
    throw new ValidationError('This classwork does not accept online submissions.')
  }

  // Hard deadline: when the tutor enabled it, no new submission or resubmission is
  // accepted once the due instant has passed. Default assignments (enforce_deadline
  // false) still accept late work, flagged 'late'.
  if (assignment.enforce_deadline && Date.parse(assignment.due_date) < Date.now()) {
    throw new ValidationError('This assignment is closed - its deadline has passed.')
  }

  const { data, error } = await callReplaceOwnSubmission({
    assignmentId: assignment.id,
    driveLink: input.drive_link,
    fileName: input.file_name ?? null,
  })
  if (error) throw mapReplaceSubmissionError(error.message)

  // Tell the class's tutors that work was turned in so they see it without
  // having to open the grading queue. Mirrors the student new-assignment
  // notification. Best-effort: the submission is already committed, so a
  // notification failure must never fail the turn-in.
  await notifyClassTutorsOfSubmission(assignment, actor)

  return data as Submission
}

/** Best-effort: notify a class's tutors, and the student's mentors, that a student turned work in. */
async function notifyClassTutorsOfSubmission(assignment: Assignment, student: Profile): Promise<void> {
  await notifyClassRoleBestEffort(assignment.class_id, ['tutors', 'mentors'], {
    kind: 'submission',
    title: `New submission: ${assignment.title}`,
    body: `${student.full_name ?? student.email} turned in their work.`,
    link: `/assignments/${assignment.id}`,
  })
}

export async function recordSubmissionFromActionInput(
  actor: Profile,
  input: RecordSubmissionActionInput,
): Promise<Submission> {
  return recordSubmission(actor, validateRecordSubmissionInput(input))
}

/**
 * The id of the student's active submission for this assignment, creating an empty
 * (attachment-based, no link) one if none exists yet. ENSURE, not replace: files are
 * attached to this row via /api/attachments, so a second file must land on the SAME
 * submission rather than superseding the first and orphaning it. Finding and creating are one
 * database step under the submission lock, so two files uploaded at once share a submission.
 * Enforces the same enrolled/open/deadline rules as a link submission.
 */
export async function ensureActiveSubmissionId(actor: Profile, assignmentId: string): Promise<string> {
  const id = validateUuidField(assignmentId, 'Missing assignment.')
  const { data, error } = await callEnsureSubmissionForStudent(id, actor.id)
  if (error || !data) throw mapReplaceSubmissionError(error?.message ?? 'no submission returned')
  if (data.created) {
    // A new submission was turned in, exactly as through recordSubmission - tell the tutors.
    const assignment = await getAssignment(id)
    if (assignment) await notifyClassTutorsOfSubmission(assignment, actor)
  }
  return data.id
}

function validateSubmissionIdInput(input: { submission_id?: FormDataEntryValue | null }): string {
  return validateUuidField(input.submission_id, 'Missing submission.')
}

/**
 * A student withdraws their OWN still-ungraded active submission, retracting it so
 * they can resubmit later (Classroom parity - before grading, work is the student's
 * to pull back). Graded work can't be withdrawn - the tutor reopens it instead. The
 * row is kept as history (is_active=false), like a superseded version; RLS already
 * permits a student to write their own submission (is_self_active(student_id)).
 */
export async function withdrawSubmission(actor: Profile, submissionId: string): Promise<{ assignmentId: string }> {
  const submission = await getSubmission(submissionId)
  if (!submission || submission.student_id !== actor.id) throw new NotFoundError('Submission not found')
  if (!submission.is_active) throw new ValidationError('That submission was already replaced or withdrawn.')
  if (submission.score != null || submission.graded_at != null) {
    throw new ValidationError("Graded work can't be withdrawn - ask your tutor to reopen it.")
  }
  const withdrawn = await markInactiveForStudent(submissionId, actor.id)
  // The pre-checks passed on the read above, but the conditional write matched
  // nothing - a tutor's grade landed in between. Report it as the same graded-work
  // rule rather than silently reporting success on a row that's now graded.
  if (!withdrawn) {
    throw new ValidationError("Graded work can't be withdrawn - ask your tutor to reopen it.")
  }
  // Turning work IN notifies the class tutors, so pulling it back must too - otherwise their
  // grading queue still shows work that is no longer there to grade.
  const assignment = await getAssignment(submission.assignment_id)
  if (assignment) {
    await notifyClassRoleBestEffort(assignment.class_id, ['tutors', 'mentors'], {
      kind: 'submission',
      title: `${actor.full_name ?? actor.email} withdrew their submission`,
      body: assignment.title,
      link: `/classroom/${assignment.class_id}/classwork`,
    })
  }
  return { assignmentId: submission.assignment_id }
}

export async function withdrawSubmissionFromActionInput(
  actor: Profile,
  input: { submission_id?: FormDataEntryValue | null },
): Promise<{ assignmentId: string }> {
  return withdrawSubmission(actor, validateSubmissionIdInput(input))
}
