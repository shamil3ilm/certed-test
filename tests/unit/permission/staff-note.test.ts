import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/session/actor-context', () => ({ getActorContext: vi.fn() }))
vi.mock('@/lib/permission/class-write', () => ({ canWriteClass: vi.fn() }))

import { getActorContext } from '@/lib/session/actor-context'
import { canWriteClass } from '@/lib/permission/class-write'
import { canEditStaffNote } from '@/lib/permission/staff-note'

const actor = { id: 'u-1' } as never
const actorWith = (...allowed: string[]) => ({ capabilities: { allowed: new Set(allowed) } }) as never

beforeEach(() => vi.resetAllMocks())

describe('canEditStaffNote (class-relative)', () => {
  it('lets a manageClassContent holder write the note in a class they have write access to', async () => {
    vi.mocked(getActorContext).mockResolvedValue(actorWith('manageAttendance', 'manageClassContent'))
    vi.mocked(canWriteClass).mockResolvedValue(true)
    await expect(canEditStaffNote(actor, 'class-1')).resolves.toBe(true)
    expect(canWriteClass).toHaveBeenCalledWith(actor, 'class-1')
  })

  it('refuses a manageClassContent holder on an unrelated class (no class write authority)', async () => {
    vi.mocked(getActorContext).mockResolvedValue(actorWith('manageAttendance', 'manageClassContent'))
    vi.mocked(canWriteClass).mockResolvedValue(false)
    await expect(canEditStaffNote(actor, 'class-2')).resolves.toBe(false)
  })

  it('refuses an actor holding only manageAttendance without manageClassContent', async () => {
    vi.mocked(getActorContext).mockResolvedValue(actorWith('manageAttendance'))
    await expect(canEditStaffNote(actor, 'class-1')).resolves.toBe(false)
    expect(canWriteClass).not.toHaveBeenCalled()
  })
})
