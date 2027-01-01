import { describe, it, expect, vi } from 'vitest'

/**
 * R16 mock-parity guard: the mock RPC semantics must match the migration chain.
 *
 * Since 0129, both `teaches_class` (READ/calendar/attendance scope, 0043/0082) and
 * `teaches_class_write` (WRITE scope, 0129) include active tutors of the class AND mentors
 * of an actively enrolled student (`mentors_class`), keeping mock and Postgres RLS aligned.
 */

// Controlled store so the test is independent of the seed / .mock-db.json.
const rows: Record<string, Record<string, unknown>[]> = {
  profiles: [
    { id: 'tut', auth_user_id: 'u-tut', email: 't@x' },
    { id: 'men', auth_user_id: 'u-men', email: 'm@x' },
  ],
  class_tutors: [{ tutor_id: 'tut', class_id: 'C', active: true }],
  enrollments: [{ student_id: 'stu', class_id: 'C', active: true }],
  mentorships: [{ mentor_id: 'men', student_id: 'stu', active: true }],
  persona_assignments: [
    { profile_id: 'men', persona_name: 'mentor', scope_type: 'student', scope_id: 'stu', status: 'active' },
  ],
}
vi.mock('@/lib/mock/store', () => ({ table: (n: string) => rows[n] ?? [], persist: () => {} }))
vi.mock('@/lib/mock/session', () => ({ getMockUidFromStore: vi.fn() }))

import { getMockUidFromStore } from '@/lib/mock/session'
import { createMockServerClient } from '@/lib/mock/client'

async function rpcAs(uid: string, fn: string, classId: string): Promise<unknown> {
  vi.mocked(getMockUidFromStore).mockResolvedValue(uid)
  const client = await createMockServerClient()
  const { data } = await (client as unknown as { rpc: (f: string, a: unknown) => Promise<{ data: unknown }> }).rpc(fn, {
    p_class_id: classId,
  })
  return data
}

describe('mock RPC parity: teaches_class and teaches_class_write (R16 / 0129)', () => {
  it('both teaches_class and teaches_class_write grant mentee-class and taught-class scope, refusing other classes', async () => {
    // Mentor of a student enrolled in class C: both READ and WRITE allowed.
    expect(await rpcAs('u-men', 'teaches_class', 'C')).toBe(true)
    expect(await rpcAs('u-men', 'teaches_class_write', 'C')).toBe(true)
    // Tutor of C: both yes.
    expect(await rpcAs('u-tut', 'teaches_class', 'C')).toBe(true)
    expect(await rpcAs('u-tut', 'teaches_class_write', 'C')).toBe(true)
    // A class the mentor does not mentor: neither READ nor WRITE.
    expect(await rpcAs('u-men', 'teaches_class', 'OTHER')).toBe(false)
    expect(await rpcAs('u-men', 'teaches_class_write', 'OTHER')).toBe(false)
  })
})
