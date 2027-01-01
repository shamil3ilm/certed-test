'use client'

import { useMemo, useState } from 'react'
import { DAYS, type Opt } from './types'
import { ClassSelect, TutorSelect } from './pickers'
import { Input, Select } from '../../form'
import { useViewerTimeZone } from '../../ViewerTimeZone'

export function SlotForm({
  classes,
  tutors,
  tutorsByClass,
  busy,
  onSubmit,
}: {
  classes: Opt[]
  tutors: Opt[]
  tutorsByClass?: Record<string, string[]>
  busy: boolean
  onSubmit: (body: Record<string, unknown>) => Promise<boolean>
}) {
  const viewerTz = useViewerTimeZone()
  const [classId, setClassId] = useState(classes[0]?.id ?? '')
  const [subject, setSubject] = useState('')
  const [tutorId, setTutorId] = useState('')
  const [day, setDay] = useState(1)
  const [start, setStart] = useState('09:00')
  const [end, setEnd] = useState('10:00')
  const [room, setRoom] = useState('')
  const classTutors = useMemo(() => {
    const allowed = tutorsByClass?.[classId]
    if (!allowed || allowed.length === 0) return tutors
    const set = new Set(allowed)
    return tutors.filter((t) => set.has(t.id))
  }, [classId, tutors, tutorsByClass])

  return (
    <form
      className="grid gap-2 sm:grid-cols-2"
      onSubmit={async (event) => {
        event.preventDefault()
        const ok = await onSubmit({
          class_id: classId,
          subject,
          day_of_week: day,
          start_time: start,
          end_time: end,
          tutor_id: tutorId || undefined,
          mode_or_location: room || undefined,
          // Store the slot in the zone it's entered in (the tutor's own zone); each
          // viewer sees it converted to theirs. No conversion on save.
          timezone: viewerTz,
        })
        if (ok) {
          setSubject('')
          setTutorId('')
          setRoom('')
        }
      }}
    >
      <ClassSelect
        classes={classes}
        value={classId}
        onChange={(nextClassId) => {
          setClassId(nextClassId)
          setTutorId('')
        }}
      />
      <label className="text-sm">
        Subject
        <Input
          className="mt-1"
          placeholder="e.g. Algebra"
          value={subject}
          required
          onChange={(event) => setSubject(event.target.value)}
        />
      </label>
      <TutorSelect tutors={classTutors} value={tutorId} onChange={setTutorId} />
      <label className="text-sm">
        Day
        <Select className="mt-1" value={day} onChange={(event) => setDay(Number(event.target.value))}>
          {DAYS.map((label, index) => (
            <option key={label} value={index}>
              {label}
            </option>
          ))}
        </Select>
      </label>
      <label className="text-sm">
        Start (your time)
        <Input type="time" className="mt-1" value={start} required onChange={(event) => setStart(event.target.value)} />
      </label>
      <label className="text-sm">
        End (your time)
        <Input type="time" className="mt-1" value={end} required onChange={(event) => setEnd(event.target.value)} />
      </label>
      <p className="text-meta text-slate-600 sm:col-span-2">
        Times are in your time zone ({viewerTz}). Everyone else sees them converted to their own.
      </p>
      <label className="text-sm">
        Room / mode
        <Input
          className="mt-1"
          placeholder="Room 1 / Online"
          value={room}
          onChange={(event) => setRoom(event.target.value)}
        />
      </label>
      <button type="submit" disabled={busy || !classId} className="btn btn-primary w-full sm:col-span-2">
        {busy ? 'Saving...' : 'Add weekly slot'}
      </button>
    </form>
  )
}
