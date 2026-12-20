import { z } from 'zod'
import { titleField } from '@/lib/validation/fields'
import { linkUrl } from './url'
import {
  ASSIGNMENT_TYPES,
  DEFAULT_ASSIGNMENT_TYPE,
  MAX_ASSIGNMENT_MARKS,
  MIN_ASSIGNMENT_MARKS,
  classworkTypeLabel,
  isMarksOptional,
} from '@/lib/assignments/types'

const MAX_SCORE_DB_LIMIT = 9999.99

// Strict ISO-8601 instant (the client sends new Date(...).toISOString()). Rejects
// rollover/non-ISO strings like "2026-02-30" or "June 20 2026" that Date.parse
// would silently accept and shift into the wrong stored due instant.
const isoDate = z.string().datetime()

export const createAssignmentSchema = z
  .object({
    class_id: z.string().uuid('Select a valid class.'),
    // Trim before length checks so a whitespace-only title ("   ") collapses to ""
    // and is rejected, matching the edit path (which already trims). Otherwise it
    // passes min(1) and renders an empty heading.
    title: titleField,
    description: z.string().trim().max(5000, 'Description must be 5000 characters or fewer.').optional(),
    due_date: isoDate, // absolute ISO instant (client converts its local input to UTC)
    attachment_drive_link: linkUrl.optional(),
    topic: z.string().trim().max(60, 'Topic must be 60 characters or fewer.').optional(),
    // Optional for homeworks and practice sheets; required for evaluations, quizzes,
    // and exams so every assessment grades out of a total.
    max_marks: z
      .number('Enter valid max marks.')
      .min(MIN_ASSIGNMENT_MARKS, `Max marks must be between ${MIN_ASSIGNMENT_MARKS} and ${MAX_ASSIGNMENT_MARKS}.`)
      .max(MAX_ASSIGNMENT_MARKS, `Max marks must be between ${MIN_ASSIGNMENT_MARKS} and ${MAX_ASSIGNMENT_MARKS}.`)
      .nullable()
      .optional(),
    // Hard deadline: when true, submissions close after due_date (enforced in
    // recordSubmission). Optional/absent -> false (always-accept-late, the default).
    enforce_deadline: z.boolean().optional(),
    // The kind of classwork. Absent -> 'homework'.
    type: z.enum(ASSIGNMENT_TYPES).optional(),
    // Whether a student submits online. Absent -> defaulted from type in the service
    // (false for sat assessments, true otherwise).
    expects_submission: z.boolean().optional(),
    // Optional END of a timed window (e.g. a 10:00-12:00 exam); due_date is the start.
    ends_at: isoDate.optional(),
  })
  .superRefine((data, ctx) => {
    const resolvedType = data.type ?? DEFAULT_ASSIGNMENT_TYPE
    if (!isMarksOptional(resolvedType) && data.max_marks == null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['max_marks'],
        message: `Max marks is required for ${classworkTypeLabel(resolvedType)}.`,
      })
    }
  })

/** A tutor's mark + optional feedback on one submission. A null score un-grades it. */
export const gradeSchema = z.object({
  score: z
    .number('Enter a valid mark.')
    .min(0, 'Mark must be 0 or greater.')
    .max(MAX_SCORE_DB_LIMIT, `Mark cannot exceed ${MAX_SCORE_DB_LIMIT}.`)
    .nullable(),
  feedback: z.string().max(2000, 'Feedback must be 2000 characters or fewer.').optional(),
})
