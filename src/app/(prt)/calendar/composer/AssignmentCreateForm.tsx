'use client'

import { useState, type FormEvent } from 'react'
import { AlertBanner } from '@/lib/ui'
import { Field, Input, Select, Textarea } from '../../form'
import { api } from '../timetable/api'
import type { Opt } from '../calendar-types'
import { calendarDateInZone } from '../calendar-config'
import {
  CLASSWORK_TYPES,
  MAX_ASSIGNMENT_MARKS,
  MIN_ASSIGNMENT_MARKS,
  type ClassworkType,
  classworkSingularLabel,
  defaultExpectsSubmission,
  isMarksOptional,
  isTimedAssessment,
  validateMaxMarksInput,
} from '../../assignments/classwork-types'

export function AssignmentCreateForm({
  date,
  classes,
  onSuccess,
  onError,
}: {
  date: string
  classes: Opt[]
  onSuccess: () => void
  onError: (message: string) => void
}) {
  const todayYmd = calendarDateInZone(new Date(), Intl.DateTimeFormat().resolvedOptions().timeZone)
  const [dueDate, setDueDate] = useState(() => (date < todayYmd ? todayYmd : date))
  const [dueTime, setDueTime] = useState('17:00')
  const [classId, setClassId] = useState(classes[0]?.id ?? '')
  const [type, setType] = useState<ClassworkType>('exam')
  const [title, setTitle] = useState('')
  const [maxMarks, setMaxMarks] = useState('100')
  const [description, setDescription] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const isExamKind = isTimedAssessment(type)
  const marksOptional = isMarksOptional(type)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)

    if (!classId) {
      const message = 'Please select a class.'
      setError(message)
      onError(message)
      setBusy(false)
      return
    }

    if (!title.trim()) {
      const message = 'Title is required.'
      setError(message)
      onError(message)
      setBusy(false)
      return
    }

    const marksCheck = validateMaxMarksInput(maxMarks, type)
    if (!marksCheck.ok) {
      setError(marksCheck.error)
      onError(marksCheck.error)
      setBusy(false)
      return
    }
    const marksNum = marksCheck.value ?? undefined

    try {
      const dueInstant = new Date(`${dueDate}T${dueTime || '17:00'}:00`)
      if (Number.isNaN(dueInstant.getTime())) {
        throw new Error('Please select a valid date and time.')
      }

      await api('/api/assignments', 'POST', {
        class_id: classId,
        title: title.trim(),
        due_date: dueInstant.toISOString(),
        type,
        max_marks: marksNum,
        description: description.trim() || undefined,
        expects_submission: defaultExpectsSubmission(type),
      })
      onSuccess()
    } catch (submitError) {
      const message = submitError instanceof Error ? submitError.message : 'Failed to schedule assignment'
      setError(message)
      onError(message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="mt-4 grid gap-3 sm:grid-cols-2">
      {error && (
        <AlertBanner tone="warning" className="sm:col-span-2">
          {error}
        </AlertBanner>
      )}

      <Field label="Type" className="sm:col-span-2">
        <Select value={type} onChange={(event) => setType(event.target.value as ClassworkType)}>
          {CLASSWORK_TYPES.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </Select>
      </Field>

      <Field label="Class" className="sm:col-span-2">
        <Select value={classId} onChange={(event) => setClassId(event.target.value)} required>
          {classes.length === 0 && <option value="">No classes available</option>}
          {classes.map((course) => (
            <option key={course.id} value={course.id}>
              {course.name}
            </option>
          ))}
        </Select>
      </Field>

      <Field label="Title" className="sm:col-span-2">
        <Input
          value={title}
          required
          maxLength={200}
          onChange={(event) => setTitle(event.target.value)}
          placeholder={isExamKind ? 'e.g. Midterm Examination' : 'e.g. Chapter 4 Problem Set'}
        />
      </Field>

      <Field label="Due / Exam date">
        <Input
          type="date"
          value={dueDate}
          min={todayYmd}
          required
          onChange={(event) => setDueDate(event.target.value)}
        />
      </Field>

      <Field label="Time">
        <Input type="time" value={dueTime} required onChange={(event) => setDueTime(event.target.value)} />
      </Field>

      <Field label={marksOptional ? 'Max marks (optional)' : 'Max marks'} className="sm:col-span-2">
        <Input
          type="number"
          min={MIN_ASSIGNMENT_MARKS}
          max={MAX_ASSIGNMENT_MARKS}
          step="0.5"
          value={maxMarks}
          required={!marksOptional}
          onChange={(event) => setMaxMarks(event.target.value)}
        />
      </Field>

      <Field label="Instructions / Description (optional)" className="sm:col-span-2">
        <Textarea
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          placeholder="Details, covered chapters, or submission guidelines..."
          maxLength={5000}
          rows={3}
        />
      </Field>

      <div className="flex justify-end gap-2 sm:col-span-2">
        <button type="submit" disabled={busy || classes.length === 0} className="btn btn-primary">
          {busy
            ? 'Saving...'
            : isExamKind
              ? `Schedule ${classworkSingularLabel(type).toLowerCase()}`
              : `Save ${classworkSingularLabel(type).toLowerCase()}`}
        </button>
      </div>
    </form>
  )
}
