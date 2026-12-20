import { describe, it, expect, vi, beforeEach } from 'vitest'
import { makeClient, queryBuilder } from '../../stubs/supabase-query-builder'

vi.mock('@/lib/permission', () => ({ canWriteClass: vi.fn(), assertClassActive: vi.fn() }))
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }))
vi.mock('@/lib/data/audit', () => ({ writeAudit: vi.fn() }))
vi.mock('@/lib/services/notifications', () => ({ notifyClassRoleBestEffort: vi.fn() }))

import { canWriteClass, assertClassActive } from '@/lib/permission'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { writeAudit } from '@/lib/data/audit'
import { notifyClassRoleBestEffort } from '@/lib/services/notifications'
import {
  createAssignment,
  createAssignmentFromApiInput,
  archiveAssignment,
  archiveAssignmentFromActionInput,
  editAssignment,
  editAssignmentFromActionInput,
  listAssignments,
  validateCreateAssignmentInput,
  validateArchiveAssignmentInput,
  validateEditAssignmentInput,
} from '@/lib/services/assignments'
import { PermissionError, NotFoundError, ValidationError } from '@/lib/errors'

const actor = { id: 'tutor-1', email: 't@x.c', role: 'tutor', status: 'active' } as any
const assignmentRow = {
  id: 'a-1',
  class_id: 'class-1',
  title: 'HW',
  description: null,
  due_date: '2026-07-20T00:00:00.000Z',
  attachment_drive_link: null,
  topic: null,
  max_marks: 100,
  type: 'homework',
  expects_submission: true,
  ends_at: null,
  created_by: 'tutor-1',
  status: 'active',
  created_at: 't',
}

beforeEach(() => vi.resetAllMocks())

describe('createAssignment', () => {
  it('rejects a caller who cannot manage the class, without a DB write or audit', async () => {
    vi.mocked(canWriteClass).mockResolvedValueOnce(false)
    await expect(
      createAssignment(actor, { class_id: 'class-1', title: 'x', description: null, due_date: 't' }),
    ).rejects.toBeInstanceOf(PermissionError)
    expect(createClient).not.toHaveBeenCalled()
    expect(writeAudit).not.toHaveBeenCalled()
  })

  it('creates and audits assignment.create for a manager (explicit gate — RLS alone was the prior guard)', async () => {
    vi.mocked(canWriteClass).mockResolvedValueOnce(true)
    vi.mocked(createClient).mockResolvedValueOnce(makeClient({ data: assignmentRow, error: null }) as any)
    const created = await createAssignment(actor, {
      class_id: 'class-1',
      title: 'HW',
      description: null,
      due_date: 't',
    })
    expect(created.id).toBe('a-1')
    expect(writeAudit).toHaveBeenCalledWith({
      actor_id: 'tutor-1',
      action: 'assignment.create',
      entity_type: 'assignment',
      entity_id: 'a-1',
    })
  })

  it('notifies the class students that new work was posted', async () => {
    vi.mocked(canWriteClass).mockResolvedValueOnce(true)
    vi.mocked(createClient).mockResolvedValueOnce(
      makeClient({ data: { ...assignmentRow, description: 'Read ch.4' }, error: null }) as any,
    )
    await createAssignment(actor, { class_id: 'class-1', title: 'HW', description: 'Read ch.4', due_date: 't' })
    expect(notifyClassRoleBestEffort).toHaveBeenCalledWith(
      'class-1',
      ['students', 'tutors', 'mentors'],
      expect.objectContaining({
        kind: 'assignment',
        title: 'New homework: HW',
        body: 'Read ch.4',
        link: '/classroom/class-1/classwork#assignment-a-1',
      }),
      'tutor-1',
    )
  })

  it('stamps created_by on the insert (regression: silently dropped in the repos->services move)', async () => {
    vi.mocked(canWriteClass).mockResolvedValueOnce(true)
    const client = makeClient({ data: assignmentRow, error: null })
    vi.mocked(createClient).mockResolvedValueOnce(client as any)
    await createAssignment(actor, { class_id: 'class-1', title: 'HW', description: null, due_date: 't' })
    const builder = client.from.mock.results[0].value
    expect(builder.insert).toHaveBeenCalledWith(expect.objectContaining({ created_by: 'tutor-1' }))
  })

  it('rejects creating content on an archived class, without writing or auditing', async () => {
    vi.mocked(canWriteClass).mockResolvedValueOnce(true)
    vi.mocked(assertClassActive).mockRejectedValueOnce(new ValidationError('That class is archived.'))
    await expect(
      createAssignment(actor, { class_id: 'class-1', title: 'HW', description: null, due_date: 't' }),
    ).rejects.toBeInstanceOf(ValidationError)
    expect(createClient).not.toHaveBeenCalled()
    expect(writeAudit).not.toHaveBeenCalled()
  })
})

describe('createAssignment API-input helpers', () => {
  it('validates API payloads and normalizes the assignment create shape', () => {
    expect(
      validateCreateAssignmentInput({
        class_id: '550e8400-e29b-41d4-a716-446655440000',
        title: 'Homework',
        description: 'Solve all',
        due_date: '2026-07-20T00:00:00.000Z',
        attachment_drive_link: 'https://example.com/brief',
        topic: 'Chapter 1',
        max_marks: 100,
      }),
    ).toEqual({
      class_id: '550e8400-e29b-41d4-a716-446655440000',
      title: 'Homework',
      description: 'Solve all',
      due_date: '2026-07-20T00:00:00.000Z',
      attachment_drive_link: 'https://example.com/brief',
      topic: 'Chapter 1',
      max_marks: 100,
      enforce_deadline: false,
      type: 'homework',
      expects_submission: true,
      ends_at: null,
    })
  })

  it('defaults an exam to no online submission and keeps its time window', () => {
    const result = validateCreateAssignmentInput({
      class_id: '550e8400-e29b-41d4-a716-446655440000',
      title: 'Midterm',
      due_date: '2026-07-20T09:00:00.000Z',
      max_marks: 50,
      type: 'exam',
      ends_at: '2026-07-20T11:00:00.000Z',
    })
    expect(result.type).toBe('exam')
    expect(result.expects_submission).toBe(false)
    expect(result.ends_at).toBe('2026-07-20T11:00:00.000Z')
    expect(result.enforce_deadline).toBe(false)
  })

  it('rejects a create whose ends_at is not after due_date', () => {
    expect(() =>
      validateCreateAssignmentInput({
        class_id: '550e8400-e29b-41d4-a716-446655440000',
        title: 'Midterm',
        due_date: '2026-07-20T11:00:00.000Z',
        max_marks: 50,
        type: 'exam',
        ends_at: '2026-07-20T10:00:00.000Z',
      }),
    ).toThrow(ValidationError)
  })

  it('rejects invalid create payloads with a typed validation error', () => {
    expect(() =>
      validateCreateAssignmentInput({
        class_id: 'bad',
        title: '',
        due_date: 'bad',
      }),
    ).toThrow(ValidationError)
  })

  it('delegates validated API input into the assignment create flow', async () => {
    vi.mocked(canWriteClass).mockResolvedValueOnce(true)
    vi.mocked(createClient).mockResolvedValueOnce(makeClient({ data: assignmentRow, error: null }) as any)
    const created = await createAssignmentFromApiInput(actor, {
      class_id: '550e8400-e29b-41d4-a716-446655440000',
      title: 'HW',
      due_date: '2026-07-20T00:00:00.000Z',
      max_marks: 20,
    })
    expect(created.id).toBe('a-1')
  })
})

describe('archiveAssignment / editAssignment', () => {
  it('throws NotFoundError for a missing id, without a permission check', async () => {
    vi.mocked(createClient).mockResolvedValueOnce(makeClient({ data: null, error: null }) as any)
    await expect(archiveAssignment(actor, 'missing', 'archived')).rejects.toBeInstanceOf(NotFoundError)
    expect(canWriteClass).not.toHaveBeenCalled()
  })

  it('rejects a non-manager without writing or auditing', async () => {
    vi.mocked(createClient).mockResolvedValueOnce(makeClient({ data: assignmentRow, error: null }) as any)
    vi.mocked(canWriteClass).mockResolvedValueOnce(false)
    await expect(archiveAssignment(actor, 'a-1', 'archived')).rejects.toBeInstanceOf(PermissionError)
    expect(writeAudit).not.toHaveBeenCalled()
  })

  it('archive audits assignment.archive, restore audits assignment.restore', async () => {
    vi.mocked(createClient).mockResolvedValueOnce(makeClient({ data: assignmentRow, error: null }) as any)
    vi.mocked(canWriteClass).mockResolvedValueOnce(true)
    vi.mocked(createClient).mockResolvedValueOnce(makeClient({ data: [{ id: 'a-1' }], error: null }) as any)
    await archiveAssignment(actor, 'a-1', 'archived')
    expect(writeAudit).toHaveBeenCalledWith({
      actor_id: 'tutor-1',
      action: 'assignment.archive',
      entity_type: 'assignment',
      entity_id: 'a-1',
    })
    expect(notifyClassRoleBestEffort).toHaveBeenCalledWith(
      'class-1',
      ['students', 'tutors', 'mentors'],
      expect.objectContaining({ title: 'Assignment withdrawn: HW' }),
      'tutor-1',
    )

    vi.mocked(createClient).mockResolvedValueOnce(makeClient({ data: assignmentRow, error: null }) as any)
    vi.mocked(canWriteClass).mockResolvedValueOnce(true)
    vi.mocked(createClient).mockResolvedValueOnce(makeClient({ data: [{ id: 'a-1' }], error: null }) as any)
    await archiveAssignment(actor, 'a-1', 'active')
    expect(writeAudit).toHaveBeenCalledWith({
      actor_id: 'tutor-1',
      action: 'assignment.restore',
      entity_type: 'assignment',
      entity_id: 'a-1',
    })
  })

  it('refuses to restore an assignment onto an archived class, without writing', async () => {
    vi.mocked(createClient).mockResolvedValueOnce(makeClient({ data: assignmentRow, error: null }) as any) // requireManageable
    vi.mocked(canWriteClass).mockResolvedValueOnce(true)
    vi.mocked(assertClassActive).mockRejectedValueOnce(new ValidationError('That class is archived.'))
    await expect(archiveAssignment(actor, 'a-1', 'active')).rejects.toBeInstanceOf(ValidationError)
    expect(writeAudit).not.toHaveBeenCalled()
  })

  it('edit audits assignment.edit', async () => {
    vi.mocked(createClient).mockResolvedValueOnce(makeClient({ data: assignmentRow, error: null }) as any)
    vi.mocked(canWriteClass).mockResolvedValueOnce(true)
    vi.mocked(createClient).mockResolvedValueOnce(makeClient({ data: [{ id: 'a-1' }], error: null }) as any)
    await editAssignment(actor, 'a-1', { title: 'New' })
    expect(writeAudit).toHaveBeenCalledWith({
      actor_id: 'tutor-1',
      action: 'assignment.edit',
      entity_type: 'assignment',
      entity_id: 'a-1',
    })
  })

  it('edits a due date atomically via the reclassify RPC, and audits on success', async () => {
    vi.mocked(createClient).mockResolvedValueOnce(makeClient({ data: assignmentRow, error: null }) as any) // requireManageable read
    vi.mocked(canWriteClass).mockResolvedValueOnce(true)
    // Changing the due date takes the atomic path: one edit_assignment_and_reclassify
    // RPC that updates the assignment AND re-stamps its submissions in one txn.
    const admin = makeClient({ data: null, error: null }, { data: null, error: null })
    vi.mocked(createAdminClient).mockReturnValueOnce(admin as any)
    await editAssignment(actor, 'a-1', { due_date: '2026-08-01T00:00:00.000Z' })
    expect(admin.rpc).toHaveBeenCalledWith('edit_assignment_and_reclassify', expect.objectContaining({ p_id: 'a-1' }))
    expect(writeAudit).toHaveBeenCalledWith({
      actor_id: 'tutor-1',
      action: 'assignment.edit',
      entity_type: 'assignment',
      entity_id: 'a-1',
    })
  })

  it('tells the class when the deadline moves - not the editor', async () => {
    vi.mocked(createClient).mockResolvedValueOnce(makeClient({ data: assignmentRow, error: null }) as any)
    vi.mocked(canWriteClass).mockResolvedValueOnce(true)
    vi.mocked(createAdminClient).mockReturnValueOnce(
      makeClient({ data: null, error: null }, { data: null, error: null }) as any,
    )
    await editAssignment(actor, 'a-1', { due_date: '2026-08-01T00:00:00.000Z' })
    expect(notifyClassRoleBestEffort).toHaveBeenCalledWith(
      'class-1',
      ['students', 'tutors', 'mentors'],
      expect.objectContaining({ title: 'Due date changed: HW', body: 'now due 2026-08-01' }),
      'tutor-1',
    )
  })

  it('tells the class when the total marks change', async () => {
    vi.mocked(createClient).mockResolvedValueOnce(makeClient({ data: assignmentRow, error: null }) as any)
    vi.mocked(canWriteClass).mockResolvedValueOnce(true)
    vi.mocked(createClient).mockResolvedValueOnce(makeClient({ data: [{ id: 'a-1' }], error: null }) as any)
    await editAssignment(actor, 'a-1', { max_marks: 50 })
    expect(notifyClassRoleBestEffort).toHaveBeenCalledWith(
      'class-1',
      ['students', 'tutors', 'mentors'],
      expect.objectContaining({ title: 'Marks changed: HW', body: 'now out of 50' }),
      'tutor-1',
    )
  })

  it('stays quiet for an edit nobody plans around', async () => {
    vi.mocked(createClient).mockResolvedValueOnce(makeClient({ data: assignmentRow, error: null }) as any)
    vi.mocked(canWriteClass).mockResolvedValueOnce(true)
    vi.mocked(createClient).mockResolvedValueOnce(makeClient({ data: [{ id: 'a-1' }], error: null }) as any)
    await editAssignment(actor, 'a-1', { title: 'New' })
    expect(notifyClassRoleBestEffort).not.toHaveBeenCalled()
  })

  it('surfaces an atomic edit+reclassify failure and does not audit (the DB rolled both back)', async () => {
    vi.mocked(createClient).mockResolvedValueOnce(makeClient({ data: assignmentRow, error: null }) as any) // requireManageable read
    vi.mocked(canWriteClass).mockResolvedValueOnce(true)
    // RPC fails -> its transaction rolled back BOTH the assignment and the
    // submissions, so there is no app-side rollback to perform; the error just
    // propagates and nothing is audited.
    vi.mocked(createAdminClient).mockReturnValueOnce(
      makeClient({ data: null, error: null }, { data: null, error: { message: 'reclassify failed' } }) as any,
    )
    await expect(editAssignment(actor, 'a-1', { due_date: '2026-08-01T00:00:00.000Z' })).rejects.toThrow(
      'assignments.editAndReclassify: reclassify failed',
    )
    expect(writeAudit).not.toHaveBeenCalled()
  })
})

describe('listAssignments', () => {
  it('filters by classIds via .in() when given a set of classes (the grading queue)', async () => {
    const client = { from: vi.fn(() => queryBuilder({ data: [], error: null })) }
    vi.mocked(createClient).mockResolvedValueOnce(client as any)
    await listAssignments({ classIds: ['class-1', 'class-2'] })
    const builder = client.from.mock.results[0].value
    expect(builder.in).toHaveBeenCalledWith('class_id', ['class-1', 'class-2'])
  })

  it('filters by type via .eq() (the dashboard exam widget)', async () => {
    const client = { from: vi.fn(() => queryBuilder({ data: [], error: null })) }
    vi.mocked(createClient).mockResolvedValueOnce(client as any)
    await listAssignments({ type: 'exam', activeOnly: true })
    const builder = client.from.mock.results[0].value
    expect(builder.eq).toHaveBeenCalledWith('type', 'exam')
  })
})

describe('assignment action-input helpers', () => {
  it('validates archive payloads from the action layer', () => {
    expect(
      validateArchiveAssignmentInput({
        id: '550e8400-e29b-41d4-a716-446655440000',
        status: 'active',
      }),
    ).toEqual({
      id: '550e8400-e29b-41d4-a716-446655440000',
      status: 'active',
    })
  })

  it('validates edit payloads and normalizes the patch', () => {
    expect(
      validateEditAssignmentInput({
        id: '550e8400-e29b-41d4-a716-446655440000',
        title: ' Homework ',
        description: ' Solve all ',
        due_date: '2026-07-20T00:00:00.000Z',
        attachment_drive_link: 'https://example.com/brief',
        max_marks: '20',
      }),
    ).toEqual({
      id: '550e8400-e29b-41d4-a716-446655440000',
      patch: {
        title: 'Homework',
        description: 'Solve all',
        due_date: '2026-07-20T00:00:00.000Z',
        attachment_drive_link: 'https://example.com/brief',
        topic: null,
        max_marks: 20,
        enforce_deadline: false,
      },
    })
  })

  it('patches the type/window fields on edit when the form sends them', () => {
    const result = validateEditAssignmentInput({
      id: '550e8400-e29b-41d4-a716-446655440000',
      title: 'Midterm',
      description: '',
      due_date: '2026-07-20T09:00:00.000Z',
      attachment_drive_link: '',
      topic: '',
      max_marks: '50',
      type: 'exam',
      expects_submission: '',
      ends_at: '2026-07-20T11:00:00.000Z',
      enforce_deadline: 'on',
    })
    expect(result.patch.type).toBe('exam')
    expect(result.patch.expects_submission).toBe(false)
    expect(result.patch.ends_at).toBe('2026-07-20T11:00:00.000Z')
    // In-person -> the deadline can't apply, so it's forced off despite the checkbox.
    expect(result.patch.enforce_deadline).toBe(false)
  })

  it('leaves the type fields untouched on edit when the form omits them (old client)', () => {
    const result = validateEditAssignmentInput({
      id: '550e8400-e29b-41d4-a716-446655440000',
      title: 'HW',
      description: '',
      due_date: '2026-07-20T09:00:00.000Z',
      attachment_drive_link: '',
      topic: '',
      max_marks: '20',
    })
    expect(result.patch).not.toHaveProperty('type')
    expect(result.patch).not.toHaveProperty('expects_submission')
    expect(result.patch).not.toHaveProperty('ends_at')
  })

  it('preserves topic and max_marks in the edit patch when supplied', () => {
    // The validator turns a missing value into null, so an edit that dropped
    // topic or max_marks would wipe them (a null max drops that assignment from
    // the report-card average). Passing them through must round-trip the real values.
    const result = validateEditAssignmentInput({
      id: '550e8400-e29b-41d4-a716-446655440000',
      title: 'Homework',
      description: 'Solve all',
      due_date: '2026-07-20T00:00:00.000Z',
      attachment_drive_link: '',
      topic: ' Algebra ',
      max_marks: '100',
    })
    expect(result.patch).toMatchObject({ topic: 'Algebra', max_marks: 100 })
  })

  it('rejects invalid edit payloads with a typed validation error', () => {
    expect(() =>
      validateEditAssignmentInput({
        id: 'bad',
        title: '',
        description: '',
        due_date: 'bad',
        attachment_drive_link: 'javascript:alert(1)',
      }),
    ).toThrow(ValidationError)
  })

  it('allows optional max marks for homework and practice_sheet, and requires them for assessments', () => {
    const hwCreate = validateCreateAssignmentInput({
      class_id: '550e8400-e29b-41d4-a716-446655440000',
      title: 'HW',
      due_date: '2026-07-20T00:00:00.000Z',
      type: 'homework',
    })
    expect(hwCreate.max_marks).toBeNull()

    const sheetCreate = validateCreateAssignmentInput({
      class_id: '550e8400-e29b-41d4-a716-446655440000',
      title: 'Sheet 1',
      due_date: '2026-07-20T00:00:00.000Z',
      type: 'practice_sheet',
      max_marks: null,
    })
    expect(sheetCreate.max_marks).toBeNull()

    for (const assessmentType of ['evaluation', 'quiz', 'exam'] as const) {
      expect(() =>
        validateCreateAssignmentInput({
          class_id: '550e8400-e29b-41d4-a716-446655440000',
          title: 'Assessment',
          due_date: '2026-07-20T00:00:00.000Z',
          type: assessmentType,
        }),
      ).toThrow(/max marks is required/i)
    }

    const hwEdit = validateEditAssignmentInput({
      id: '550e8400-e29b-41d4-a716-446655440000',
      title: 'HW',
      description: '',
      due_date: '2026-07-20T00:00:00.000Z',
      attachment_drive_link: '',
      type: 'practice_sheet',
      max_marks: '',
    })
    expect(hwEdit.patch.max_marks).toBeNull()

    expect(() =>
      validateEditAssignmentInput({
        id: '550e8400-e29b-41d4-a716-446655440000',
        title: 'Eval 1',
        description: '',
        due_date: '2026-07-20T00:00:00.000Z',
        attachment_drive_link: '',
        type: 'evaluation',
        max_marks: '',
      }),
    ).toThrow(/max marks is required for evaluation/i)

    expect(() =>
      validateEditAssignmentInput({
        id: '550e8400-e29b-41d4-a716-446655440000',
        title: 'HW',
        description: '',
        due_date: '2026-07-20T00:00:00.000Z',
        attachment_drive_link: '',
        max_marks: '', // omitted type -> legacy safety guard
      }),
    ).toThrow(/max marks is required/i)

    const maxAllowed = validateCreateAssignmentInput({
      class_id: '550e8400-e29b-41d4-a716-446655440000',
      title: 'Final Exam',
      due_date: '2026-07-20T00:00:00.000Z',
      type: 'exam',
      max_marks: 100,
    })
    expect(maxAllowed.max_marks).toBe(100)

    expect(() =>
      validateCreateAssignmentInput({
        class_id: '550e8400-e29b-41d4-a716-446655440000',
        title: 'HW',
        due_date: '2026-07-20T00:00:00.000Z',
        type: 'homework',
        max_marks: 0,
      }),
    ).toThrow(/between 1 and 100/i)

    expect(() =>
      validateCreateAssignmentInput({
        class_id: '550e8400-e29b-41d4-a716-446655440000',
        title: 'HW',
        due_date: '2026-07-20T00:00:00.000Z',
        type: 'homework',
        max_marks: 101,
      }),
    ).toThrow(/between 1 and 100/i)

    expect(() =>
      validateEditAssignmentInput({
        id: '550e8400-e29b-41d4-a716-446655440000',
        title: 'HW',
        description: '',
        due_date: '2026-07-20T00:00:00.000Z',
        attachment_drive_link: '',
        type: 'homework',
        max_marks: '101',
      }),
    ).toThrow(/between 1 and 100/i)
  })

  it('notifies cleanly when optional max marks are removed on edit', async () => {
    vi.mocked(createClient).mockResolvedValueOnce(makeClient({ data: assignmentRow, error: null }) as any)
    vi.mocked(canWriteClass).mockResolvedValueOnce(true)
    vi.mocked(createClient).mockResolvedValueOnce(makeClient({ data: [{ id: 'a-1' }], error: null }) as any)
    await editAssignment(actor, 'a-1', { max_marks: null })
    expect(notifyClassRoleBestEffort).toHaveBeenCalledWith(
      'class-1',
      ['students', 'tutors', 'mentors'],
      expect.objectContaining({ title: 'Marks changed: HW', body: 'max marks removed' }),
      'tutor-1',
    )
  })

  it('delegates archive/edit action input through the service boundary', async () => {
    vi.mocked(createClient).mockResolvedValueOnce(makeClient({ data: assignmentRow, error: null }) as any)
    vi.mocked(canWriteClass).mockResolvedValueOnce(true)
    vi.mocked(createClient).mockResolvedValueOnce(makeClient({ data: [{ id: 'a-1' }], error: null }) as any)
    await archiveAssignmentFromActionInput(actor, {
      id: '550e8400-e29b-41d4-a716-446655440000',
      status: 'archived',
    })
    expect(writeAudit).toHaveBeenLastCalledWith({
      actor_id: 'tutor-1',
      action: 'assignment.archive',
      entity_type: 'assignment',
      entity_id: '550e8400-e29b-41d4-a716-446655440000',
    })

    vi.mocked(createClient).mockResolvedValueOnce(makeClient({ data: assignmentRow, error: null }) as any)
    vi.mocked(canWriteClass).mockResolvedValueOnce(true)
    vi.mocked(createClient).mockResolvedValueOnce(makeClient({ data: [{ id: 'a-1' }], error: null }) as any)
    await editAssignmentFromActionInput(actor, {
      id: '550e8400-e29b-41d4-a716-446655440000',
      title: ' Homework ',
      description: ' Solve all ',
      due_date: '2026-07-20T00:00:00.000Z',
      attachment_drive_link: 'https://example.com/brief',
      max_marks: '20',
    })
    expect(writeAudit).toHaveBeenLastCalledWith({
      actor_id: 'tutor-1',
      action: 'assignment.edit',
      entity_type: 'assignment',
      entity_id: '550e8400-e29b-41d4-a716-446655440000',
    })
  })
})
