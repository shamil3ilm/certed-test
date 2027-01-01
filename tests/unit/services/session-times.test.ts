import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/permission', () => ({ canManageClass: vi.fn() }))
vi.mock('@/lib/permission/class', () => ({ mentorAuthorityClassIds: vi.fn() }))
vi.mock('@/lib/permission/personas', () => ({ loadPersonaFlags: vi.fn() }))
vi.mock('@/lib/services/class-tutor-validation', () => ({ assertClassTutor: vi.fn() }))
vi.mock('@/lib/services/users', () => ({ getProfileById: vi.fn() }))
vi.mock('@/lib/data/class-membership', () => ({
  selectActiveTutorRowsForClass: vi.fn(),
  selectActiveEnrollmentRowsForClass: vi.fn(async () => []),
  selectActiveClassIdsForStudent: vi.fn(async () => []),
}))
vi.mock('@/lib/data/class-sessions', () => ({
  selectRecentSessions: vi.fn(),
  selectTutorOverlappingSessions: vi.fn(),
  selectStudentOverlappingSessions: vi.fn(async () => []),
  selectSessionsForDate: vi.fn(),
  selectSessionsForDateAsService: vi.fn(),
  selectSessionByIdAsService: vi.fn(),
  insertSession: vi.fn(),
  updateSessionById: vi.fn(),
  deleteSessionById: vi.fn(),
  writeStudentSessionFeedback: vi.fn(),
}))
vi.mock('@/lib/services/service-helpers', () => ({ auditPrivilegedAction: vi.fn() }))

import { canManageClass } from '@/lib/permission'
import { mentorAuthorityClassIds } from '@/lib/permission/class'
import { loadPersonaFlags } from '@/lib/permission/personas'
import { assertClassTutor } from '@/lib/services/class-tutor-validation'
import { getProfileById } from '@/lib/services/users'
import { selectActiveTutorRowsForClass } from '@/lib/data/class-membership'
import {
  insertSession,
  selectSessionByIdAsService,
  selectTutorOverlappingSessions,
  selectStudentOverlappingSessions,
  updateSessionById,
} from '@/lib/data/class-sessions'
import { resolveExamMonitor, saveSessionTimes } from '@/lib/services/attendance/sessions'
import { PermissionError, ValidationError } from '@/lib/errors'

const ACTOR = 'a0000000-0000-4000-8000-000000000001'
const OTHER_TUTOR = 'b0000000-0000-4000-8000-000000000002'
const actor = { id: ACTOR } as any
const base = { classId: 'class-1', sessionDate: '2026-08-05' }

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(canManageClass).mockResolvedValue(true)
  vi.mocked(insertSession).mockResolvedValue({ id: 's1' } as any)
  vi.mocked(selectTutorOverlappingSessions).mockResolvedValue([])
  vi.mocked(selectStudentOverlappingSessions).mockResolvedValue([])
  vi.mocked(mentorAuthorityClassIds).mockResolvedValue(new Set())
})

describe('saveSessionTimes - the session records WHICH subject was taught', () => {
  beforeEach(() => {
    vi.mocked(selectActiveTutorRowsForClass).mockResolvedValue([{ id: 'ct1', tutor_id: ACTOR }] as any)
  })

  it('does NOT relabel an existing session when the class is later re-pointed', async () => {
    // The whole point of the session carrying its own subject: editing yesterday's times must
    // not rewrite what yesterday taught. Stamping happens on INSERT, and the update path must
    // match that by leaving the column alone.
    vi.mocked(selectSessionByIdAsService).mockResolvedValue({
      id: 'e0000000-0000-4000-8000-000000000009',
      class_id: 'class-1',
      subject_id: 'sub-old',
    } as any)
    vi.mocked(updateSessionById).mockResolvedValue({ id: 'e0000000-0000-4000-8000-000000000009' } as any)

    await saveSessionTimes(actor, {
      ...base,
      sessionId: 'e0000000-0000-4000-8000-000000000009',
      actual_start: '2026-08-05T09:00:00.000Z',
      actual_end: '2026-08-05T10:00:00.000Z',
    } as any)

    expect(Object.keys(vi.mocked(updateSessionById).mock.calls[0][1])).not.toContain('subject_id')
  })
})

describe('saveSessionTimes - each recording is its own record', () => {
  const SESSION_ID = 'e0000000-0000-4000-8000-000000000009'

  beforeEach(() => {
    vi.mocked(selectActiveTutorRowsForClass).mockResolvedValue([{ id: 'ct1', tutor_id: ACTOR }] as any)
  })

  it('INSERTS a new session when no session id is supplied - a second entry that day does not replace the first', async () => {
    await saveSessionTimes(actor, {
      ...base,
      actual_start: '2026-08-05T09:00:00.000Z',
      actual_end: '2026-08-05T10:00:00.000Z',
    })
    await saveSessionTimes(actor, {
      ...base,
      actual_start: '2026-08-05T11:00:00.000Z',
      actual_end: '2026-08-05T12:00:00.000Z',
    })
    // Two recordings on the SAME class and date => two inserts, never an overwrite.
    expect(insertSession).toHaveBeenCalledTimes(2)
    expect(updateSessionById).not.toHaveBeenCalled()
    expect(insertSession).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ class_id: 'class-1', session_date: '2026-08-05' }),
    )
  })

  it('UPDATES the named session when a session id is supplied', async () => {
    vi.mocked(selectSessionByIdAsService).mockResolvedValue({
      id: SESSION_ID,
      class_id: 'class-1',
      session_date: '2026-08-05',
      actual_start: null,
      actual_end: null,
      updated_at: '2026-08-05T08:00:00.000Z',
    } as any)
    vi.mocked(updateSessionById).mockResolvedValue({ id: SESSION_ID } as any)
    await saveSessionTimes(actor, {
      ...base,
      sessionId: SESSION_ID,
      actual_start: '2026-08-05T09:00:00.000Z',
      actual_end: '2026-08-05T10:00:00.000Z',
    })
    // The timestamp the editor loaded is carried into the write as an optimistic lock.
    expect(updateSessionById).toHaveBeenCalledWith(
      SESSION_ID,
      expect.objectContaining({ tutor_id: ACTOR }),
      '2026-08-05T08:00:00.000Z',
    )
    expect(insertSession).not.toHaveBeenCalled()
  })

  it('refuses the save when another editor changed the session first', async () => {
    vi.mocked(selectSessionByIdAsService).mockResolvedValue({
      id: SESSION_ID,
      class_id: 'class-1',
      session_date: '2026-08-05',
      actual_start: null,
      actual_end: null,
      updated_at: '2026-08-05T08:00:00.000Z',
    } as any)
    // The guarded write matched nothing: the row moved underneath this editor. Reporting it
    // is the point - a silent overwrite would leave hours_recorded_by attesting to hours
    // that were replaced, and the audit describing an edit that no longer stands.
    vi.mocked(updateSessionById).mockResolvedValue(null as any)
    await expect(
      saveSessionTimes(actor, {
        ...base,
        sessionId: SESSION_ID,
        actual_start: '2026-08-05T09:00:00.000Z',
        actual_end: '2026-08-05T10:00:00.000Z',
      }),
    ).rejects.toThrow(/changed by someone else/)
  })

  it('refuses a session id belonging to ANOTHER class', async () => {
    vi.mocked(selectSessionByIdAsService).mockResolvedValue({
      id: SESSION_ID,
      class_id: 'a-different-class',
      session_date: '2026-08-05',
    } as any)
    await expect(saveSessionTimes(actor, { ...base, sessionId: SESSION_ID })).rejects.toBeInstanceOf(PermissionError)
    expect(updateSessionById).not.toHaveBeenCalled()
    expect(insertSession).not.toHaveBeenCalled()
  })
})

describe('saveSessionTimes tutor_id guard', () => {
  it('defaults tutor_id to the recorder when they teach the class', async () => {
    vi.mocked(selectActiveTutorRowsForClass).mockResolvedValue([{ id: 'ct1', tutor_id: ACTOR }] as any)
    await saveSessionTimes(actor, { ...base })
    expect(loadPersonaFlags).not.toHaveBeenCalled()
    expect(assertClassTutor).not.toHaveBeenCalled()
    expect(insertSession).toHaveBeenCalledWith(expect.objectContaining({ tutor_id: ACTOR }))
  })

  it('defaults to the class tutor - NOT the recorder - when a mentor/admin records', async () => {
    vi.mocked(selectActiveTutorRowsForClass).mockResolvedValue([{ id: 'ct1', tutor_id: OTHER_TUTOR }] as any)
    await saveSessionTimes(actor, { ...base })
    expect(insertSession).toHaveBeenCalledWith(expect.objectContaining({ tutor_id: OTHER_TUTOR }))
  })

  it('defaults to null when the class has no assigned tutor', async () => {
    vi.mocked(selectActiveTutorRowsForClass).mockResolvedValue([])
    await saveSessionTimes(actor, { ...base })
    expect(insertSession).toHaveBeenCalledWith(expect.objectContaining({ tutor_id: null }))
  })

  it('rejects a non-mentor TUTOR recording a session for ANOTHER tutor', async () => {
    vi.mocked(loadPersonaFlags).mockResolvedValue({
      isAdmin: false,
      isSubAdmin: false,
      hasMentorAuthority: false,
    } as any)
    await expect(saveSessionTimes(actor, { ...base, tutor_id: OTHER_TUTOR })).rejects.toBeInstanceOf(PermissionError)
    expect(insertSession).not.toHaveBeenCalled()
  })

  it('lets a class MENTOR record a session for the class tutor in a mentee class, and rejects non-mentee classes', async () => {
    vi.mocked(loadPersonaFlags).mockResolvedValue({
      isAdmin: false,
      isSubAdmin: false,
      hasMentorAuthority: true,
    } as any)
    vi.mocked(mentorAuthorityClassIds).mockResolvedValue(new Set(['class-1']))
    vi.mocked(assertClassTutor).mockResolvedValue(undefined)
    await saveSessionTimes(actor, { ...base, tutor_id: OTHER_TUTOR })
    expect(assertClassTutor).toHaveBeenCalledWith(OTHER_TUTOR, 'class-1')
    expect(insertSession).toHaveBeenCalledWith(expect.objectContaining({ tutor_id: OTHER_TUTOR }))

    vi.mocked(mentorAuthorityClassIds).mockResolvedValue(new Set(['other-class']))
    await expect(saveSessionTimes(actor, { ...base, tutor_id: OTHER_TUTOR })).rejects.toBeInstanceOf(PermissionError)
  })

  it('lets a SUB-ADMIN record for another tutor - RLS already permits it', async () => {
    // 0092 gave sub_admin academy-wide authority over class-scoped tables and widened
    // teaches_class() accordingly, so class_sessions_insert already accepts this row.
    // The app was refusing what the database allows - the app/RLS divergence 0092 set
    // out to remove.
    vi.mocked(loadPersonaFlags).mockResolvedValue({ isAdmin: false, isSubAdmin: true } as any)
    vi.mocked(assertClassTutor).mockResolvedValue(undefined)
    await saveSessionTimes(actor, { ...base, tutor_id: OTHER_TUTOR })
    expect(assertClassTutor).toHaveBeenCalledWith(OTHER_TUTOR, 'class-1')
    expect(insertSession).toHaveBeenCalledWith(expect.objectContaining({ tutor_id: OTHER_TUTOR }))
  })

  it('rejects a malformed tutor_id even from an admin', async () => {
    vi.mocked(loadPersonaFlags).mockResolvedValue({ isAdmin: true } as any)
    await expect(saveSessionTimes(actor, { ...base, tutor_id: 'not-a-uuid' })).rejects.toBeInstanceOf(ValidationError)
    expect(assertClassTutor).not.toHaveBeenCalled()
    expect(insertSession).not.toHaveBeenCalled()
  })

  it('lets an admin record for another tutor who is assigned to the class', async () => {
    vi.mocked(loadPersonaFlags).mockResolvedValue({ isAdmin: true } as any)
    vi.mocked(assertClassTutor).mockResolvedValue(undefined)
    await saveSessionTimes(actor, { ...base, tutor_id: OTHER_TUTOR })
    expect(assertClassTutor).toHaveBeenCalledWith(OTHER_TUTOR, 'class-1')
    expect(insertSession).toHaveBeenCalledWith(expect.objectContaining({ tutor_id: OTHER_TUTOR }))
  })

  it('preserves existing tutor_id when editing a session without passing tutor_id', async () => {
    vi.mocked(selectSessionByIdAsService).mockResolvedValue({
      id: 'e0000000-0000-4000-8000-000000000009',
      class_id: 'class-1',
      session_date: '2026-08-05',
      tutor_id: OTHER_TUTOR,
      actual_start: null,
      actual_end: null,
      updated_at: '2026-08-05T08:00:00.000Z',
    } as any)
    vi.mocked(updateSessionById).mockResolvedValue({ id: 'e0000000-0000-4000-8000-000000000009' } as any)
    vi.mocked(selectActiveTutorRowsForClass).mockResolvedValue([{ id: 'ct1', tutor_id: ACTOR }] as any)

    await saveSessionTimes(actor, {
      ...base,
      sessionId: 'e0000000-0000-4000-8000-000000000009',
      actual_start: '2026-08-05T09:00:00.000Z',
      actual_end: '2026-08-05T10:00:00.000Z',
    })

    expect(updateSessionById).toHaveBeenCalledWith(
      'e0000000-0000-4000-8000-000000000009',
      expect.objectContaining({ tutor_id: OTHER_TUTOR }),
      '2026-08-05T08:00:00.000Z',
    )
  })

  it('assigns the default class tutor when an existing session had null tutor_id', async () => {
    vi.mocked(selectSessionByIdAsService).mockResolvedValue({
      id: 'e0000000-0000-4000-8000-000000000009',
      class_id: 'class-1',
      session_date: '2026-08-05',
      tutor_id: null,
      actual_start: null,
      actual_end: null,
      updated_at: '2026-08-05T08:00:00.000Z',
    } as any)
    vi.mocked(updateSessionById).mockResolvedValue({ id: 'e0000000-0000-4000-8000-000000000009' } as any)
    vi.mocked(selectActiveTutorRowsForClass).mockResolvedValue([{ id: 'ct1', tutor_id: ACTOR }] as any)

    await saveSessionTimes(actor, {
      ...base,
      sessionId: 'e0000000-0000-4000-8000-000000000009',
      actual_start: '2026-08-05T09:00:00.000Z',
      actual_end: '2026-08-05T10:00:00.000Z',
    })

    expect(updateSessionById).toHaveBeenCalledWith(
      'e0000000-0000-4000-8000-000000000009',
      expect.objectContaining({ tutor_id: ACTOR }),
      '2026-08-05T08:00:00.000Z',
    )
  })

  it('lets an admin update tutor_id on an existing session to another class tutor', async () => {
    vi.mocked(selectSessionByIdAsService).mockResolvedValue({
      id: 'e0000000-0000-4000-8000-000000000009',
      class_id: 'class-1',
      session_date: '2026-08-05',
      tutor_id: ACTOR,
      actual_start: null,
      actual_end: null,
      updated_at: '2026-08-05T08:00:00.000Z',
    } as any)
    vi.mocked(updateSessionById).mockResolvedValue({ id: 'e0000000-0000-4000-8000-000000000009' } as any)
    vi.mocked(loadPersonaFlags).mockResolvedValue({ isAdmin: true } as any)
    vi.mocked(assertClassTutor).mockResolvedValue(undefined)

    await saveSessionTimes(actor, {
      ...base,
      sessionId: 'e0000000-0000-4000-8000-000000000009',
      tutor_id: OTHER_TUTOR,
      actual_start: '2026-08-05T09:00:00.000Z',
      actual_end: '2026-08-05T10:00:00.000Z',
    })

    expect(assertClassTutor).toHaveBeenCalledWith(OTHER_TUTOR, 'class-1')
    expect(updateSessionById).toHaveBeenCalledWith(
      'e0000000-0000-4000-8000-000000000009',
      expect.objectContaining({ tutor_id: OTHER_TUTOR }),
      '2026-08-05T08:00:00.000Z',
    )
  })

  it('propagates the assignment failure when the tutor does not teach this class', async () => {
    vi.mocked(loadPersonaFlags).mockResolvedValue({ isAdmin: true } as any)
    vi.mocked(assertClassTutor).mockRejectedValue(
      new ValidationError('tutor_id must be a tutor assigned to this class'),
    )
    await expect(saveSessionTimes(actor, { ...base, tutor_id: OTHER_TUTOR })).rejects.toBeInstanceOf(ValidationError)
    expect(insertSession).not.toHaveBeenCalled()
  })
})

describe('saveSessionTimes window validation', () => {
  const START = '2026-08-05T10:00:00.000Z'

  it('rejects an end BEFORE the start', async () => {
    await expect(
      saveSessionTimes(actor, { ...base, actual_start: START, actual_end: '2026-08-05T09:00:00.000Z' }),
    ).rejects.toBeInstanceOf(ValidationError)
    expect(insertSession).not.toHaveBeenCalled()
  })

  it('rejects an end EQUAL to the start (zero-length)', async () => {
    await expect(saveSessionTimes(actor, { ...base, actual_start: START, actual_end: START })).rejects.toBeInstanceOf(
      ValidationError,
    )
    expect(insertSession).not.toHaveBeenCalled()
  })

  it('rejects an end with NO start', async () => {
    await expect(saveSessionTimes(actor, { ...base, actual_start: '', actual_end: START })).rejects.toBeInstanceOf(
      ValidationError,
    )
    expect(insertSession).not.toHaveBeenCalled()
  })

  it('rejects a session longer than 24 hours', async () => {
    await expect(
      saveSessionTimes(actor, { ...base, actual_start: START, actual_end: '2026-08-06T11:00:00.000Z' }),
    ).rejects.toBeInstanceOf(ValidationError)
    expect(insertSession).not.toHaveBeenCalled()
  })

  it('accepts a valid window (end after start, within a day)', async () => {
    vi.mocked(selectActiveTutorRowsForClass).mockResolvedValue([])
    await saveSessionTimes(actor, { ...base, actual_start: START, actual_end: '2026-08-05T11:30:00.000Z' })
    expect(insertSession).toHaveBeenCalledWith(
      expect.objectContaining({ actual_start: START, actual_end: '2026-08-05T11:30:00.000Z' }),
    )
  })
})

describe('saveSessionTimes higher authority requirement on already-recorded times', () => {
  const SESSION_ID = 'e0000000-0000-4000-8000-000000000009'
  const EXISTING_START = '2026-08-05T09:00:00.000Z'
  const EXISTING_END = '2026-08-05T10:00:00.000Z'

  const timedSession = {
    id: SESSION_ID,
    class_id: 'class-1',
    session_date: '2026-08-05',
    tutor_id: ACTOR,
    kind: 'regular',
    actual_start: EXISTING_START,
    actual_end: EXISTING_END,
    updated_at: '2026-08-05T08:00:00.000Z',
  }

  beforeEach(() => {
    vi.mocked(selectSessionByIdAsService).mockResolvedValue(timedSession as any)
    vi.mocked(updateSessionById).mockResolvedValue({ id: SESSION_ID } as any)
  })

  it('rejects a plain tutor modifying already-recorded session times', async () => {
    vi.mocked(loadPersonaFlags).mockResolvedValue({
      isAdmin: false,
      isSubAdmin: false,
      hasMentorAuthority: false,
    } as any)

    await expect(
      saveSessionTimes(actor, {
        ...base,
        sessionId: SESSION_ID,
        actual_start: '2026-08-05T09:30:00.000Z',
        actual_end: '2026-08-05T10:30:00.000Z',
      }),
    ).rejects.toThrow(/Modifying already-recorded session times or session type requires approval/)

    expect(updateSessionById).not.toHaveBeenCalled()
  })

  it('rejects a plain tutor reclassifying the session kind on an already-recorded session', async () => {
    vi.mocked(loadPersonaFlags).mockResolvedValue({
      isAdmin: false,
      isSubAdmin: false,
      hasMentorAuthority: false,
    } as any)

    await expect(
      saveSessionTimes(actor, {
        ...base,
        sessionId: SESSION_ID,
        actual_start: EXISTING_START,
        actual_end: EXISTING_END,
        kind: 'demo',
      }),
    ).rejects.toThrow(/Modifying already-recorded session times or session type requires approval/)

    expect(updateSessionById).not.toHaveBeenCalled()
  })

  it('permits a plain tutor to update summary or staff_note when times and kind are untouched', async () => {
    vi.mocked(loadPersonaFlags).mockResolvedValue({
      isAdmin: false,
      isSubAdmin: false,
      hasMentorAuthority: false,
    } as any)

    await saveSessionTimes(actor, {
      ...base,
      sessionId: SESSION_ID,
      actual_start: EXISTING_START,
      actual_end: EXISTING_END,
      summary: 'Updated lesson recap',
      canEditStaffNote: true,
      staff_note: 'Internal follow up note',
    })

    expect(updateSessionById).toHaveBeenCalledWith(
      SESSION_ID,
      expect.objectContaining({
        actual_start: EXISTING_START,
        actual_end: EXISTING_END,
        summary: 'Updated lesson recap',
        staff_note: 'Internal follow up note',
      }),
      '2026-08-05T08:00:00.000Z',
    )
  })

  it('allows an admin to modify already-recorded session times', async () => {
    vi.mocked(loadPersonaFlags).mockResolvedValue({
      isAdmin: true,
      isSubAdmin: false,
      hasMentorAuthority: false,
    } as any)

    await saveSessionTimes(actor, {
      ...base,
      sessionId: SESSION_ID,
      actual_start: '2026-08-05T09:15:00.000Z',
      actual_end: '2026-08-05T10:15:00.000Z',
    })

    expect(updateSessionById).toHaveBeenCalledWith(
      SESSION_ID,
      expect.objectContaining({
        actual_start: '2026-08-05T09:15:00.000Z',
        actual_end: '2026-08-05T10:15:00.000Z',
      }),
      '2026-08-05T08:00:00.000Z',
    )
  })

  it('allows a class mentor to modify already-recorded session times', async () => {
    vi.mocked(loadPersonaFlags).mockResolvedValue({
      isAdmin: false,
      isSubAdmin: false,
      hasMentorAuthority: true,
    } as any)
    vi.mocked(mentorAuthorityClassIds).mockResolvedValue(new Set(['class-1']))

    await saveSessionTimes(actor, {
      ...base,
      sessionId: SESSION_ID,
      actual_start: '2026-08-05T09:15:00.000Z',
      actual_end: '2026-08-05T10:15:00.000Z',
    })

    expect(updateSessionById).toHaveBeenCalledWith(
      SESSION_ID,
      expect.objectContaining({
        actual_start: '2026-08-05T09:15:00.000Z',
        actual_end: '2026-08-05T10:15:00.000Z',
      }),
      '2026-08-05T08:00:00.000Z',
    )
  })

  it('treats equivalent instants (+00:00 vs .000Z) as unchanged when a plain tutor edits summary', async () => {
    vi.mocked(selectSessionByIdAsService).mockResolvedValue({
      id: SESSION_ID,
      class_id: 'class-1',
      tutor_id: ACTOR,
      actual_start: '2026-08-05T09:00:00+00:00',
      actual_end: '2026-08-05T10:00:00+00:00',
      kind: 'regular',
      monitor_id: null,
    } as any)
    vi.mocked(loadPersonaFlags).mockResolvedValue({
      isAdmin: false,
      isSubAdmin: false,
      hasMentorAuthority: false,
    } as any)

    await saveSessionTimes(actor, {
      ...base,
      sessionId: SESSION_ID,
      actual_start: EXISTING_START,
      actual_end: EXISTING_END,
      summary: 'Recap without shifting times',
    })

    expect(updateSessionById).toHaveBeenCalled()
  })

  it('requires mentor or admin approval when clearing the monitor on an already-timed exam', async () => {
    vi.mocked(selectSessionByIdAsService).mockResolvedValue({
      id: SESSION_ID,
      class_id: 'class-1',
      tutor_id: ACTOR,
      actual_start: EXISTING_START,
      actual_end: EXISTING_END,
      kind: 'exam',
      monitor_id: OTHER_TUTOR,
    } as any)
    vi.mocked(loadPersonaFlags).mockResolvedValue({
      isAdmin: false,
      isSubAdmin: false,
      hasMentorAuthority: false,
    } as any)

    await expect(
      saveSessionTimes(actor, {
        ...base,
        sessionId: SESSION_ID,
        actual_start: EXISTING_START,
        actual_end: EXISTING_END,
        kind: 'exam',
        monitor_id: '',
      }),
    ).rejects.toThrow(/Modifying already-recorded session times or session type requires approval/)
  })
})

describe('resolveExamMonitor', () => {
  it('allows a class mentor to designate another exam monitor on their mentee class, while blocking plain tutors and non-mentee classes', async () => {
    vi.mocked(getProfileById).mockResolvedValue({ id: OTHER_TUTOR, role: 'tutor', status: 'active' } as any)
    vi.mocked(loadPersonaFlags).mockResolvedValue({
      isAdmin: false,
      isSubAdmin: false,
      hasMentorAuthority: true,
    } as any)
    vi.mocked(mentorAuthorityClassIds).mockResolvedValue(new Set(['class-1']))
    await expect(resolveExamMonitor(actor, OTHER_TUTOR, ACTOR, 'class-1')).resolves.toBe(OTHER_TUTOR)

    vi.mocked(mentorAuthorityClassIds).mockResolvedValue(new Set(['other-class']))
    await expect(resolveExamMonitor(actor, OTHER_TUTOR, ACTOR, 'class-1')).rejects.toBeInstanceOf(PermissionError)

    vi.mocked(loadPersonaFlags).mockResolvedValue({
      isAdmin: false,
      isSubAdmin: false,
      hasMentorAuthority: false,
    } as any)
    await expect(resolveExamMonitor(actor, OTHER_TUTOR, ACTOR, 'class-1')).rejects.toBeInstanceOf(PermissionError)
  })
})
