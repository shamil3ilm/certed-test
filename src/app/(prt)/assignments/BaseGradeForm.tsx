'use client'

import { useState, type FormEvent, type ReactNode } from 'react'
import { Field, Input } from '../form'

export interface BaseGradeFormProps {
  maxMarks: number | null
  marksOptional?: boolean
  score: number | null
  feedback: string | null
  busy?: boolean
  onSubmit: (score: string, feedback: string) => Promise<void>
  extraActions?: ReactNode
}

/**
 * Shared form layout, score input validation, feedback field, and re-seeding
 * behavior for both digital (GradeForm) and in-person (ResultGradeForm) grading.
 */
export function BaseGradeForm({
  maxMarks,
  marksOptional = false,
  score,
  feedback,
  busy = false,
  onSubmit,
  extraActions,
}: BaseGradeFormProps) {
  const [scoreValue, setScoreValue] = useState(score != null ? String(Number(score)) : '')
  const [feedbackValue, setFeedbackValue] = useState(feedback ?? '')

  // Re-seed from the server when its view of this submission's grade changes - a
  // concurrent grade, or a router.refresh() from a sibling action re-rendering
  // this keyed form. Keyed on the score/feedback signature: a tutor's own save re-renders
  // to the value they just typed, so in-progress typing isn't lost.
  const serverSignature = `${score ?? ''}|${feedback ?? ''}`
  const [seededSignature, setSeededSignature] = useState(serverSignature)
  if (seededSignature !== serverSignature) {
    setSeededSignature(serverSignature)
    setScoreValue(score != null ? String(Number(score)) : '')
    setFeedbackValue(feedback ?? '')
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    await onSubmit(scoreValue, feedbackValue)
  }

  return (
    <form onSubmit={handleSubmit} className="mt-3 flex flex-wrap items-end gap-2 border-t border-slate-100 pt-3">
      <Field label={<>Mark {maxMarks != null && <span className="text-slate-600">/ {Number(maxMarks)}</span>}</>}>
        <Input
          type="number"
          step="0.5"
          min="0"
          max={maxMarks != null ? Number(maxMarks) : undefined}
          value={scoreValue}
          onChange={(event) => setScoreValue(event.target.value)}
          placeholder="-"
          className="w-24 py-1"
        />
      </Field>
      <Field label="Feedback (optional)" className="min-w-[12rem] flex-1">
        <Input
          value={feedbackValue}
          onChange={(event) => setFeedbackValue(event.target.value)}
          placeholder="Well done - recheck Q5."
          maxLength={2000}
          className="py-1"
        />
      </Field>
      <button type="submit" disabled={busy} className="btn btn-sm btn-primary">
        {busy ? 'Saving...' : 'Save mark'}
      </button>
      {extraActions}
      {maxMarks == null &&
        (marksOptional ? (
          <p className="w-full text-xs text-slate-600">
            No max marks cap set for this type. Enter a numeric mark to record a grade.
          </p>
        ) : (
          <p className="w-full text-xs text-warning-ink">
            No max marks set - edit the assignment to grade out of a total.
          </p>
        ))}
    </form>
  )
}
