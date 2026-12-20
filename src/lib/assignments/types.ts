/**
 * Shared assignment & classwork types and helpers.
 * Pure data and helpers - safe to import from client, server, or data layers.
 */

export const ASSIGNMENT_TYPES = ['homework', 'practice_sheet', 'evaluation', 'quiz', 'exam'] as const
export type AssignmentType = (typeof ASSIGNMENT_TYPES)[number]

export const DEFAULT_ASSIGNMENT_TYPE: AssignmentType = 'homework'

/** Sat assessments that have timed windows or sit-in-person sessions */
export const ASSESSMENT_TYPES = ['evaluation', 'quiz', 'exam'] as const
export type AssessmentType = (typeof ASSESSMENT_TYPES)[number]

export const MIN_ASSIGNMENT_MARKS = 1
export const MAX_ASSIGNMENT_MARKS = 100

/** Classwork types whose max marks may be omitted */
export const OPTIONAL_MARKS_TYPES = ['homework', 'practice_sheet'] as const

export const CLASSWORK_TYPES = [
  { value: 'homework', label: 'Homeworks' },
  { value: 'practice_sheet', label: 'Practice Sheets' },
  { value: 'evaluation', label: 'Evaluation' },
  { value: 'quiz', label: 'Quiz' },
  { value: 'exam', label: 'Exam' },
] as const

const SINGULAR_LABELS: Record<AssignmentType, string> = {
  homework: 'Homework',
  practice_sheet: 'Practice Sheet',
  evaluation: 'Evaluation',
  quiz: 'Quiz',
  exam: 'Exam',
}

export type ClassworkType = AssignmentType

/** Assessments default to sat-in-person (no online submission); homeworks and
 *  practice sheets expect a submission. Mirrors the server default so the form
 *  and API agree. */
export function defaultExpectsSubmission(type: ClassworkType): boolean {
  return type === 'homework' || type === 'practice_sheet'
}

/** True for sat assessments (evaluation, quiz, exam) that carry an optional time window or in-person sitting. */
export function isTimedAssessment(type: string): boolean {
  return (ASSESSMENT_TYPES as readonly string[]).includes(type)
}

/** True when max_marks is optional (homeworks and practice sheets). */
export function isMarksOptional(type: string): boolean {
  return (OPTIONAL_MARKS_TYPES as readonly string[]).includes(type)
}

export function classworkTypeLabel(type: string): string {
  return CLASSWORK_TYPES.find((option) => option.value === type)?.label ?? 'Homeworks'
}

export function classworkSingularLabel(type: string): string {
  return SINGULAR_LABELS[type as AssignmentType] ?? 'Homework'
}

/**
 * Validate a raw max-marks string against classwork type rules (optional for
 * homeworks/practice sheets, required for assessments, and within 1-100).
 */
export function validateMaxMarksInput(
  raw: string,
  type: ClassworkType | null,
): { ok: true; value: number | null } | { ok: false; error: string } {
  const trimmed = raw.trim()
  if (!trimmed) {
    if (type && isMarksOptional(type)) return { ok: true, value: null }
    return {
      ok: false,
      error: type ? `Max marks is required for ${classworkTypeLabel(type)}.` : 'Max marks is required',
    }
  }
  const value = Number(trimmed)
  if (Number.isNaN(value) || value < MIN_ASSIGNMENT_MARKS || value > MAX_ASSIGNMENT_MARKS) {
    return { ok: false, error: `Max marks must be between ${MIN_ASSIGNMENT_MARKS} and ${MAX_ASSIGNMENT_MARKS}.` }
  }
  return { ok: true, value }
}
