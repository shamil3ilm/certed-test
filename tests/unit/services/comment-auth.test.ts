import { describe, it, expect, vi, beforeEach } from 'vitest'
import { queryBuilder } from '../../stubs/supabase-query-builder'

vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }))
vi.mock('@/lib/permission', () => ({ canAccessClass: vi.fn(), canManageClass: vi.fn() }))

import { createAdminClient } from '@/lib/supabase/admin'
import { canAccessClass, canManageClass } from '@/lib/permission'
import { assertCanComment } from '@/lib/services/comment-auth'
import { NotFoundError, PermissionError } from '@/lib/errors'

const student = { id: 'stud-1', role: 'student', status: 'active' } as any
const tutor = { id: 'teach-1', role: 'tutor', status: 'active' } as any

/** An admin client whose `.from(table)` yields a per-table result. Each
 *  data-layer lookup opens its own client, so the submission -> assignment
 *  two-step queues one of these per step; keying by table keeps each step's
 *  expected row readable at the call site. */
function tableClient(byTable: Record<string, { data: unknown; error: unknown }>) {
  return { from: vi.fn((t: string) => queryBuilder(byTable[t] ?? { data: null, error: null })) } as any
}

beforeEach(() => vi.clearAllMocks())

describe('assertCanComment - resource / meet / announcement (class membership)', () => {
  it('allows a class member to comment on a resource', async () => {
    vi.mocked(createAdminClient).mockReturnValueOnce(
      tableClient({ resources: { data: { class_id: 'c1' }, error: null } }),
    )
    vi.mocked(canAccessClass).mockResolvedValueOnce(true)
    await expect(assertCanComment(student, 'resource', 'r1')).resolves.toBeUndefined()
    expect(canAccessClass).toHaveBeenCalledWith(student, 'c1')
  })

  it('rejects a non-member with PermissionError', async () => {
    vi.mocked(createAdminClient).mockReturnValueOnce(
      tableClient({ resources: { data: { class_id: 'c1' }, error: null } }),
    )
    vi.mocked(canAccessClass).mockResolvedValueOnce(false)
    await expect(assertCanComment(student, 'resource', 'r1')).rejects.toBeInstanceOf(PermissionError)
  })

  it('404s a missing resource without a membership check', async () => {
    vi.mocked(createAdminClient).mockReturnValueOnce(tableClient({ resources: { data: null, error: null } }))
    await expect(assertCanComment(student, 'resource', 'gone')).rejects.toBeInstanceOf(NotFoundError)
    expect(canAccessClass).not.toHaveBeenCalled()
  })

  it('allows a global meet (null class) without a membership check', async () => {
    vi.mocked(createAdminClient).mockReturnValueOnce(
      tableClient({ meet_links: { data: { class_id: null }, error: null } }),
    )
    await expect(assertCanComment(student, 'meet', 'm1')).resolves.toBeUndefined()
    expect(canAccessClass).not.toHaveBeenCalled()
  })

  it('allows a class member to comment on a class announcement', async () => {
    vi.mocked(createAdminClient).mockReturnValueOnce(
      tableClient({ announcements: { data: { class_id: 'c1' }, error: null } }),
    )
    vi.mocked(canAccessClass).mockResolvedValueOnce(true)
    await expect(assertCanComment(student, 'announcement', 'an1')).resolves.toBeUndefined()
    expect(canAccessClass).toHaveBeenCalledWith(student, 'c1')
  })

  it('allows an academy-wide announcement (null class) without a membership check', async () => {
    vi.mocked(createAdminClient).mockReturnValueOnce(
      tableClient({ announcements: { data: { class_id: null }, error: null } }),
    )
    await expect(assertCanComment(student, 'announcement', 'an2')).resolves.toBeUndefined()
    expect(canAccessClass).not.toHaveBeenCalled()
  })

  it('404s a missing announcement without a membership check', async () => {
    vi.mocked(createAdminClient).mockReturnValueOnce(tableClient({ announcements: { data: null, error: null } }))
    await expect(assertCanComment(student, 'announcement', 'gone')).rejects.toBeInstanceOf(NotFoundError)
    expect(canAccessClass).not.toHaveBeenCalled()
  })

  it('blocks a student from commenting on staff-only resources, inactive meets, and unlive announcements', async () => {
    vi.mocked(canAccessClass).mockResolvedValue(true)
    vi.mocked(canManageClass).mockResolvedValue(false)

    vi.mocked(createAdminClient).mockReturnValueOnce(
      tableClient({ resources: { data: { class_id: 'c1', status: 'active', visibility: 'staff' }, error: null } }),
    )
    await expect(assertCanComment(student, 'resource', 'r-staff')).rejects.toBeInstanceOf(PermissionError)

    vi.mocked(createAdminClient).mockReturnValueOnce(
      tableClient({ meet_links: { data: { class_id: 'c1', active: false }, error: null } }),
    )
    await expect(assertCanComment(student, 'meet', 'm-archived')).rejects.toBeInstanceOf(PermissionError)

    vi.mocked(createAdminClient).mockReturnValueOnce(
      tableClient({
        announcements: {
          data: { class_id: 'c1', status: 'active', publish_at: '2099-01-01T00:00:00Z', expires_at: null },
          error: null,
        },
      }),
    )
    await expect(assertCanComment(student, 'announcement', 'an-future')).rejects.toBeInstanceOf(PermissionError)
  })
})

describe('assertCanComment - submission (owner or class tutor/admin, never a classmate)', () => {
  it('allows the owning student on their own submission (no class check)', async () => {
    vi.mocked(createAdminClient).mockReturnValueOnce(
      tableClient({ submissions: { data: { student_id: 'stud-1', assignment_id: 'a1' }, error: null } }),
    )
    await expect(assertCanComment(student, 'submission', 's1')).resolves.toBeUndefined()
    expect(canManageClass).not.toHaveBeenCalled()
  })

  it('rejects a classmate commenting on a foreign submission', async () => {
    vi.mocked(createAdminClient)
      .mockReturnValueOnce(
        tableClient({ submissions: { data: { student_id: 'other', assignment_id: 'a1' }, error: null } }),
      )
      .mockReturnValueOnce(tableClient({ assignments: { data: { class_id: 'c1' }, error: null } }))
    vi.mocked(canManageClass).mockResolvedValueOnce(false)
    await expect(assertCanComment(student, 'submission', 's1')).rejects.toBeInstanceOf(PermissionError)
  })

  it('allows the class tutor on a student submission', async () => {
    vi.mocked(createAdminClient)
      .mockReturnValueOnce(
        tableClient({ submissions: { data: { student_id: 'other', assignment_id: 'a1' }, error: null } }),
      )
      .mockReturnValueOnce(tableClient({ assignments: { data: { class_id: 'c1' }, error: null } }))
    vi.mocked(canManageClass).mockResolvedValueOnce(true)
    await expect(assertCanComment(tutor, 'submission', 's1')).resolves.toBeUndefined()
    expect(canManageClass).toHaveBeenCalledWith(tutor, 'c1')
  })

  it('404s a missing submission', async () => {
    vi.mocked(createAdminClient).mockReturnValueOnce(tableClient({ submissions: { data: null, error: null } }))
    await expect(assertCanComment(student, 'submission', 'gone')).rejects.toBeInstanceOf(NotFoundError)
  })
})
