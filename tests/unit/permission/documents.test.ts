import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/permission/personas', () => ({ loadPersonaFlags: vi.fn() }))
vi.mock('@/lib/permission/class', () => ({
  canAccessClass: vi.fn(),
  mentorAuthorityClassIds: vi.fn(),
}))
vi.mock('@/lib/permission/class-write', () => ({ canWriteClass: vi.fn() }))

import { loadPersonaFlags } from '@/lib/permission/personas'
import { canAccessClass, mentorAuthorityClassIds } from '@/lib/permission/class'
import { canWriteClass } from '@/lib/permission/class-write'
import { canDocument, documentRoleFor } from '@/lib/permission/documents'

const FLAGS = (
  o: Partial<
    Record<
      'isAdmin' | 'isSubAdmin' | 'isClassAdmin' | 'isTutor' | 'isMentor' | 'hasMentorAuthority' | 'isStudent',
      boolean
    >
  >,
) =>
  ({
    isAdmin: false,
    isSubAdmin: false,
    isClassAdmin: false,
    isTutor: false,
    isMentor: false,
    hasMentorAuthority: false,
    isStudent: false,
    ...o,
  }) as any

const actor = { id: 'u-1' } as any
const doc = { class_id: 'c-1', uploaded_by: 'u-1', visibility: 'class' as const }

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(canWriteClass).mockResolvedValue(true)
  vi.mocked(canAccessClass).mockResolvedValue(true)
  vi.mocked(mentorAuthorityClassIds).mockResolvedValue(new Set())
})

describe('documentRoleFor - role resolution (mentor supersedes tutor)', () => {
  it('resolves admin > class sub_admin > mentor > tutor > student', () => {
    expect(documentRoleFor(FLAGS({ isAdmin: true, isTutor: true }))).toBe('admin')
    // Dedicated mentor supersedes tutor in documentRoleFor; dual mentor+tutor accounts
    // still enforce mentorAuthorityClassIds per class inside canDocument.
    expect(documentRoleFor(FLAGS({ isMentor: true, isTutor: true, hasMentorAuthority: true }))).toBe('mentor')
    expect(documentRoleFor(FLAGS({ isMentor: true, hasMentorAuthority: true }))).toBe('mentor')
    // A tutor holding only student-scoped mentorship resolves as tutor; superseding edits
    // are unlocked in canDocument only for classes in mentorAuthorityClassIds.
    expect(documentRoleFor(FLAGS({ isTutor: true, hasMentorAuthority: true }))).toBe('tutor')
    expect(documentRoleFor(FLAGS({ isTutor: true }))).toBe('tutor')
    expect(documentRoleFor(FLAGS({ isStudent: true }))).toBe('student')
    // A sub_admin manages class content academy-wide, so it takes the full-control row
    // rather than falling through to 'student' (which would deny it every write AND hide
    // staff-only documents from it). It needs the RESOLVED capability as well as the
    // persona, so a deny override genuinely removes the authority (C-09).
    expect(documentRoleFor(FLAGS({ isSubAdmin: true, isClassAdmin: true }))).toBe('admin')
    // Denied by an override: falls through rather than keeping academy-wide content rights.
    expect(documentRoleFor(FLAGS({ isSubAdmin: true, isClassAdmin: false }))).toBe('student')
  })
})

describe('canDocument - student', () => {
  beforeEach(() => vi.mocked(loadPersonaFlags).mockResolvedValue(FLAGS({ isStudent: true })))

  it('may view and download a class-visible document', async () => {
    expect(await canDocument(actor, 'view', doc)).toBe(true)
    expect(await canDocument(actor, 'download', doc)).toBe(true)
  })

  it('may NOT upload, edit, delete, or share', async () => {
    for (const action of ['upload', 'edit', 'delete', 'share'] as const) {
      expect(await canDocument(actor, action, doc)).toBe(false)
    }
    // A denied matrix entry short-circuits before any class-scope query.
    expect(canWriteClass).not.toHaveBeenCalled()
  })

  it('may NOT view or download a staff-only document', async () => {
    const staffDoc = { ...doc, visibility: 'staff' as const }
    expect(await canDocument(actor, 'view', staffDoc)).toBe(false)
    expect(await canDocument(actor, 'download', staffDoc)).toBe(false)
  })
})

describe('canDocument - tutor (own-only edit/delete)', () => {
  beforeEach(() => vi.mocked(loadPersonaFlags).mockResolvedValue(FLAGS({ isTutor: true })))

  it('may upload to a class they manage', async () => {
    expect(await canDocument(actor, 'upload', doc)).toBe(true)
  })

  it('may edit/delete only what they uploaded', async () => {
    expect(await canDocument(actor, 'edit', { ...doc, uploaded_by: 'u-1' })).toBe(true)
    expect(await canDocument(actor, 'delete', { ...doc, uploaded_by: 'u-1' })).toBe(true)
    expect(await canDocument(actor, 'edit', { ...doc, uploaded_by: 'other' })).toBe(false)
    expect(await canDocument(actor, 'delete', { ...doc, uploaded_by: 'other' })).toBe(false)
  })

  it('is denied any manage action outside their class scope', async () => {
    vi.mocked(canWriteClass).mockResolvedValue(false)
    expect(await canDocument(actor, 'upload', doc)).toBe(false)
    expect(await canDocument(actor, 'edit', doc)).toBe(false)
  })

  it('gates writes on canWriteClass, and supersedes other tutors ONLY inside mentee classes', async () => {
    // A tutor who ALSO mentors gets superseding edit/delete inside their mentee's class,
    // while staying restricted to 'own' in a teaching-only class without a mentee.
    vi.mocked(loadPersonaFlags).mockResolvedValue(FLAGS({ isTutor: true, hasMentorAuthority: true }))
    vi.mocked(mentorAuthorityClassIds).mockResolvedValue(new Set(['c-1']))
    expect(await canDocument(actor, 'edit', { class_id: 'c-1', uploaded_by: 'other' })).toBe(true)
    expect(await canDocument(actor, 'edit', { class_id: 'c-2', uploaded_by: 'other' })).toBe(false)
    expect(await canDocument(actor, 'edit', { class_id: 'c-2', uploaded_by: 'u-1' })).toBe(true)

    vi.mocked(canWriteClass).mockResolvedValue(false)
    expect(await canDocument(actor, 'upload', doc)).toBe(false)
    expect(canWriteClass).toHaveBeenCalledWith(actor, doc.class_id)
  })
})

describe('canDocument - mentor: full mentee-class control, superseding tutors', () => {
  beforeEach(() => {
    vi.mocked(loadPersonaFlags).mockResolvedValue(FLAGS({ isMentor: true, hasMentorAuthority: true }))
    vi.mocked(mentorAuthorityClassIds).mockResolvedValue(new Set(['c-1']))
  })

  it('may view, download, upload, share, edit, and delete ANY document in a mentee class', async () => {
    const other = { ...doc, uploaded_by: 'a-tutor' }
    for (const action of ['view', 'download', 'upload', 'share', 'edit', 'delete'] as const) {
      expect(await canDocument(actor, action, other)).toBe(true)
    }
    expect(canWriteClass).toHaveBeenCalledWith(actor, doc.class_id)
  })

  it('is denied any manage action outside their mentee class scope', async () => {
    vi.mocked(canWriteClass).mockResolvedValue(false)
    for (const action of ['upload', 'edit', 'delete', 'share'] as const) {
      expect(await canDocument(actor, action, doc)).toBe(false)
    }
  })

  it('dual mentor+tutor supersedes in mentee class c-1, but keeps own-only in teaching-only c-2', async () => {
    vi.mocked(loadPersonaFlags).mockResolvedValue(FLAGS({ isMentor: true, isTutor: true, hasMentorAuthority: true }))
    vi.mocked(mentorAuthorityClassIds).mockResolvedValue(new Set(['c-1']))
    expect(await canDocument(actor, 'delete', { class_id: 'c-1', uploaded_by: 'a-tutor' })).toBe(true)
    expect(await canDocument(actor, 'delete', { class_id: 'c-2', uploaded_by: 'a-tutor' })).toBe(false)
    expect(await canDocument(actor, 'delete', { class_id: 'c-2', uploaded_by: 'u-1' })).toBe(true)
  })
})

describe('canDocument - admin has full control', () => {
  beforeEach(() => vi.mocked(loadPersonaFlags).mockResolvedValue(FLAGS({ isAdmin: true })))

  it('may perform every action', async () => {
    for (const action of ['view', 'upload', 'edit', 'delete', 'download', 'share'] as const) {
      expect(await canDocument(actor, action, { ...doc, uploaded_by: 'someone-else' })).toBe(true)
    }
  })
})
