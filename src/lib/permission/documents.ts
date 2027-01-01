import type { Profile } from '@/lib/auth/profile'
import { PermissionError } from '@/lib/errors'
import { canAccessClass, mentorAuthorityClassIds } from '@/lib/permission/class'
import { canWriteClass } from '@/lib/permission/class-write'
import { loadPersonaFlags } from '@/lib/permission/personas'
import type { DocumentVisibility } from '@/lib/documents/categories'

/**
 * Role-based document permissions.
 *
 * Two layers, both enforced on the server:
 *  1. This MATRIX - what each role may do in principle (configurable: it is the
 *     single source of truth; swap it for a DB-backed table later without
 *     touching callers).
 *  2. Class scope + ownership - a manage action still requires canWriteClass
 *     (admin / sub_admin / tutor-of-class / mentor of an enrolled mentee, mirroring
 *     `teaches_class_write`), a view action requires canAccessClass, and an `own`
 *     matrix entry requires the caller to be the uploader unless the caller holds
 *     mentor authority over that class.
 *
 * Never gate a document write on the matrix alone - always through canDocument.
 */

export type DocumentAction = 'view' | 'upload' | 'edit' | 'delete' | 'download' | 'share'
export type DocumentRole = 'admin' | 'mentor' | 'tutor' | 'student'

/** 'yes' = allowed, 'own' = allowed only on documents the caller uploaded,
 *  'no' = never. */
type MatrixEntry = 'yes' | 'own' | 'no'

export const DOCUMENT_PERMISSION_MATRIX: Record<DocumentRole, Record<DocumentAction, MatrixEntry>> = {
  // Full control.
  admin: { view: 'yes', upload: 'yes', edit: 'yes', delete: 'yes', download: 'yes', share: 'yes' },
  // Mentors supersede tutors inside their mentees' classes: full upload/edit/delete/share
  // over all class documents (scoped strictly to mentees' classes via canWriteClass).
  mentor: { view: 'yes', upload: 'yes', edit: 'yes', delete: 'yes', download: 'yes', share: 'yes' },
  // Uploads to classes they teach; may edit/delete only what they uploaded (unless they
  // hold mentor authority in that specific class).
  tutor: { view: 'yes', upload: 'yes', edit: 'own', delete: 'own', download: 'yes', share: 'yes' },
  // Consumes only: view allowed documents, download if permitted; no write/share.
  student: { view: 'yes', upload: 'no', edit: 'no', delete: 'no', download: 'yes', share: 'no' },
}

const MANAGE_ACTIONS: ReadonlySet<DocumentAction> = new Set(['upload', 'edit', 'delete', 'share'])

type PersonaFlags = Awaited<ReturnType<typeof loadPersonaFlags>>

/** The document role this actor holds. A person may hold several personas; class
 *  scope + mentorAuthorityClassIds below still confine mentor powers to classes
 *  with an active mentee.
 *
 *  Matched in authority order: admin -> class sub_admin -> mentor -> tutor -> student.
 *  A dedicated mentor supersedes tutor, while a tutor who also mentors a student keeps
 *  'tutor' as their base role (with superseding edit/delete unlocked only inside their
 *  mentees' classes in canDocument). */
export function documentRoleFor(flags: PersonaFlags): DocumentRole {
  if (flags.isAdmin) return 'admin'
  // A sub_admin manages class content academy-wide (manageClassContent), so it takes the
  // full-control row rather than falling through to 'student'. Ranked above mentor/tutor
  // because its authority is academy-wide, not limited to specific classes.
  //
  // isClassAdmin, not the raw persona: it is the SAME sub_admin authority resolved against
  // admin overrides, so an explicit deny actually removes the academy-wide content rights
  // instead of leaving them working behind a greyed-out UI (C-09). A sub_admin whose
  // authority was denied falls through to the mentor/tutor/student rows like anyone else.
  if (flags.isSubAdmin && flags.isClassAdmin) return 'admin'
  if (flags.isMentor) return 'mentor'
  if (flags.isTutor) return 'tutor'
  return 'student'
}

/** The target of a permission check. For `upload` only `class_id` (and the
 *  intended `visibility`) is known - there is no row yet. */
export type DocumentTarget = {
  class_id: string
  uploaded_by?: string | null
  visibility?: DocumentVisibility
}

/** May `actor` perform `action` on this document/target? Combines the matrix,
 *  class scope, ownership, and the student visibility gate. */
export async function canDocument(actor: Profile, action: DocumentAction, target: DocumentTarget): Promise<boolean> {
  const flags = await loadPersonaFlags(actor.id)
  const role = documentRoleFor(flags)
  const entry = DOCUMENT_PERMISSION_MATRIX[role][action]
  if (entry === 'no') return false

  // A manage action needs class WRITE authority, a read needs class access. Both now align
  // with RLS (`teaches_class_write` / `teaches_class` in 0129): admin, sub_admin, tutor of
  // the class, or mentor of an enrolled student in that class.
  const scoped = MANAGE_ACTIONS.has(action)
    ? await canWriteClass(actor, target.class_id)
    : await canAccessClass(actor, target.class_id)
  if (!scoped) return false

  // `own` entries (tutor edit/delete) require the caller to be the uploader, unless the
  // caller holds mentor authority over this class (mentors supersede tutors). Similarly,
  // a dual mentor+tutor editing/deleting someone else's document only supersedes in classes
  // where they actually mentor a student, never in teaching-only classes.
  const isNotOwn = !target.uploaded_by || target.uploaded_by !== actor.id
  if (entry === 'own' && isNotOwn) {
    if (!flags.hasMentorAuthority || !(await mentorAuthorityClassIds(actor.id)).has(target.class_id)) {
      return false
    }
  } else if (role === 'mentor' && flags.isTutor && (action === 'edit' || action === 'delete') && isNotOwn) {
    if (!flags.hasMentorAuthority || !(await mentorAuthorityClassIds(actor.id)).has(target.class_id)) {
      return false
    }
  }

  // A student can never view/download a staff-only document (defence-in-depth
  // over the RLS visibility gate in 0045).
  if (role === 'student' && (action === 'view' || action === 'download') && target.visibility === 'staff') {
    return false
  }

  return true
}

/** Throwing variant for service write paths. */
export async function assertCanDocument(actor: Profile, action: DocumentAction, target: DocumentTarget): Promise<void> {
  if (!(await canDocument(actor, action, target))) {
    throw new PermissionError(`Not allowed to ${action} this document.`)
  }
}
