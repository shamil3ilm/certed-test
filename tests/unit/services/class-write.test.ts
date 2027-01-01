import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/permission/personas', () => ({ loadPersonaFlags: vi.fn() }))
vi.mock('@/lib/auth/class-scope', () => ({ teachesClassWrite: vi.fn(), teachesClass: vi.fn() }))
vi.mock('@/lib/data/class-membership', () => ({ isActiveClassTutor: vi.fn(async () => false) }))
vi.mock('@/lib/permission/class', () => ({ mentorAuthorityClassIds: vi.fn(async () => new Set()) }))

import { loadPersonaFlags } from '@/lib/permission/personas'
import { teachesClassWrite } from '@/lib/auth/class-scope'
import { isActiveClassTutor } from '@/lib/data/class-membership'
import { mentorAuthorityClassIds } from '@/lib/permission/class'
import { canWriteClass } from '@/lib/permission/class-write'

const profile = { id: 'p1' } as never

beforeEach(() => vi.resetAllMocks())

describe('canWriteClass - mirrors teaches_class_write (tutor-only WRITE scope)', () => {
  it('admin may write anything, without consulting the class scope', async () => {
    vi.mocked(loadPersonaFlags).mockResolvedValue({ isAdmin: true } as never)
    expect(await canWriteClass(profile, 'class-1')).toBe(true)
    expect(await canWriteClass(profile, null)).toBe(true)
    expect(teachesClassWrite).not.toHaveBeenCalled()
  })

  it('a sub_admin may write any class, matching 0092 teaches_class_write', async () => {
    // sub_admin manages classes academy-wide. The guard requires the PERSONA (because the
    // widened RLS function checks it too, so a capability-only gate could be looser than
    // the DB and turn a write into a 500) AND the resolved capability (so a deny override
    // actually strips the authority - C-09).
    vi.mocked(loadPersonaFlags).mockResolvedValue({
      isAdmin: false,
      isSubAdmin: true,
      isClassAdmin: true,
    } as never)
    expect(await canWriteClass(profile, 'class-sub-admin')).toBe(true)
    expect(teachesClassWrite).not.toHaveBeenCalled()
  })

  it('a sub_admin with a DENY override on manageClasses falls back to explicit class membership without calling RPC (C-09)', async () => {
    vi.mocked(loadPersonaFlags).mockResolvedValue({
      isAdmin: false,
      isSubAdmin: true,
      isClassAdmin: false,
      isTutor: true,
    } as never)
    vi.mocked(isActiveClassTutor).mockResolvedValue(false)
    vi.mocked(mentorAuthorityClassIds).mockResolvedValue(new Set())
    expect(await canWriteClass(profile, 'class-sub-admin')).toBe(false)
    expect(teachesClassWrite).not.toHaveBeenCalled()
  })

  it('a sub_admin still cannot make a GLOBAL (null class) write', async () => {
    vi.mocked(loadPersonaFlags).mockResolvedValue({ isAdmin: false, isSubAdmin: true, isClassAdmin: true } as never)
    expect(await canWriteClass(profile, null)).toBe(false)
  })

  it('a non-admin global (null class) write is refused', async () => {
    vi.mocked(loadPersonaFlags).mockResolvedValue({ isAdmin: false } as never)
    expect(await canWriteClass(profile, null)).toBe(false)
    expect(teachesClassWrite).not.toHaveBeenCalled()
  })

  it('a tutor of the class may write (teaches_class_write true)', async () => {
    vi.mocked(loadPersonaFlags).mockResolvedValue({ isAdmin: false } as never)
    vi.mocked(teachesClassWrite).mockResolvedValue(true)
    expect(await canWriteClass(profile, 'class-1')).toBe(true)
    expect(teachesClassWrite).toHaveBeenCalledWith('class-1')
  })

  it('a mentor of an enrolled student is granted write in that class (teaches_class_write 0129)', async () => {
    vi.mocked(loadPersonaFlags).mockResolvedValue({ isAdmin: false } as never)
    vi.mocked(teachesClassWrite).mockResolvedValue(true)
    expect(await canWriteClass(profile, 'class-1')).toBe(true)
    vi.mocked(teachesClassWrite).mockResolvedValue(false)
    expect(await canWriteClass(profile, 'class-other')).toBe(false)
  })
})
