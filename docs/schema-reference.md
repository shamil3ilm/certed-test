# Schema reference

A high-level, table-by-table summary of the active schema and helper-function model (41 tables) — not a generated full-column dump. The source of truth is the migrations in `supabase/migrations`.

Use this file for:

- table purpose
- major schema concepts
- important helper-function relationships
- current architectural understanding of the database

Do not use this file as the sole source for:

- exact DDL
- exact indexes
- exact constraints
- exact policy SQL

For those, use the migration chain directly.

## Current migration range

The active migration chain starts at `0001` and ends at the highest-numbered file in `supabase/migrations/`.

Read the directory rather than trusting a hard-coded end number in prose.

## Core identity model

### `profiles`

Purpose:

- fixed account identity
- sign-in binding target
- lifecycle state

Key concepts:

- `role` is the fixed account identity
- `status` is the lifecycle state
- `auth_user_id` binds the profile to the auth identity

Current role values:

- `admin`
- `sub_admin`
- `tutor`
- `mentor`
- `student`

Current status values:

- `active`
- `pending`
- `disabled`

### `persona_assignments`

Purpose:

- authorization model
- global and scoped personas

Used for:

- capability resolution
- future persona expansion
- scoped access such as mentor relationships

Operational notes:

- global persona rows are synchronized to fixed identity on create and restore
- scoped persona rows are also used for relationship-based access such as mentor-to-student visibility
- revocation inactivates all scopes, not only global rows

### `capability_overrides`

Purpose:

- explicit per-profile allow and deny overrides over the persona baseline

Operational notes:

- current live use is global override scope
- hard capabilities are not override-grantable
- admin-facing capability tooling currently reflects global capability state, not every scoped access path

### `guardians`

Purpose:

- guardian/parent contact records for a student (`student_id` → `profiles`)

Notes:

- columns: `name`, `phone`, `email`, `relationship`, `is_primary`
- third-party PII: these are contact details of someone who is **not** a platform user, so
  erasing a student must delete these rows explicitly — the `profiles` row is retained for
  audit/finance FKs, so an `ON DELETE CASCADE` never fires
- RLS: `guardians_read` (SELECT only); writes go through the service role behind a
  `manageUsers` gate

### `consents`

Purpose:

- a profile's acceptance of the current policy versions (`profile_id` → `profiles`)

Notes:

- columns: `terms_version`, `privacy_version`, `guardian_consent`, `cross_border_consent`,
  `jurisdiction`, `accepted_at`
- one row per acceptance, so the history of which version a user accepted is preserved
- RLS: `consents_read` (SELECT only)

## Academic structure

### `classes`

Purpose:

- class lifecycle and class identity

### `enrollments`

Purpose:

- student-to-class relationship

### `class_tutors`

Purpose:

- tutor-to-class relationship

### `class_sessions`

Purpose:

- individual held/scheduled sessions of a class (attendance and session feedback anchor to these)

Notes:

- a class may hold SEVERAL sessions on one date (migration 0093 removed the
  `(class_id, session_date)` uniqueness); `id` is the session identifier
- hours come from the recorded window `actual_start` -> `actual_end`; a session with no
  recorded start contributes nothing to any hours report
- `subject_id` (migration 0104) records what the session TAUGHT, copied from the class at
  insert and never re-synced afterwards - re-pointing a class at another subject must not
  rewrite the subject of sessions already held (and already billed). It is what the session
  list filters on; reading the class's current subject instead would have needed a join the
  mock query builder cannot run, and would have relabelled history
- `tutor_id` is likewise the tutor RECORDED on the session, not the class's tutor today;
  `hours_recorded_by` (0102) is who entered the window, which is a different fact from who
  is paid for it
- `kind` (migration 0123) is `regular` (the default, so every earlier row reads as regular),
  `demo` or `exam`. Reports split hours by it: a demo is never working time, and an exam is the
  working time of whoever MONITORED it. Receipts and pay slips do NOT yet read it - what a demo
  or an exam should bill is undecided - and the billed-month lock does not cover it, so both
  must be revisited together when billing starts to depend on it
- `monitor_id` (0123) names who monitored an exam when that was not the session's tutor; NULL
  means the tutor did. A CHECK allows it only when `kind = 'exam'`. The RLS client may read
  `kind` but NOT `monitor_id` (it names a colleague's working time, like `hours_recorded_by`)
- the tutor double-booking exclusion constraint (0101) exempts an exam monitored by someone
  other than the tutor: the tutor is not in the room. The monitor is deliberately unconstrained,
  because one person may monitor several candidates at once

### `mentorships`

Purpose:

- mentor-to-student relationship

Notes:

- `mentor_id` is the supervising party
- mentors may be dedicated mentors or tutors who also mentor
- revoking a mentor disables these links in the current workflow
- restoring a revoked mentor does not automatically reactivate prior links in the current workflow

### `subjects`

Purpose:

- the subject master list a class is taught against (`classes.subject_id` → `subjects`)

Notes:

- columns: `name`, `active`, `created_by`
- `active` soft-retires a subject without breaking classes that reference it
- RLS: `subjects_read` (SELECT only); writes are service-role behind an admin gate

### `mentee_notes`

Purpose:

- a mentor's private pastoral notes about a mentee (`student_id`, `author_id` → `profiles`)

Notes:

- `body` is CHECK-constrained to 1–2000 characters
- deliberately minimal: no title, no category — the smallest shape that serves the purpose
- RLS: `mentee_notes_read` (SELECT only), scoped so a mentor sees only notes from **their
  own tenure** with that student; writes are service-role behind a `canMentor` gate
- erasing a student deletes these rows explicitly

## Content and learning records

### `notification_mutes`

- one row per (person, kind of notice) the person has muted, from Profile & settings (migration 0125)
- `key` is one of ten classroom kinds (a CHECK; `notification_mutes_key_check`) - `attendance_present`
  is a mute key only, for the routine "marked present" notice, not a stored notification kind. Account,
  security, finance and mentorship notices cannot be muted
- read by `notify()` with the service role, so the in-app row and its email both go quiet; a person
  reads and writes only their own rows (`is_self_active`)

### `announcements`

- class-scoped or academy-wide stream posts
- `publish_at` schedules a post for later; `live_notified_at` (migration 0124) is when its class was
  told it is live. The write that posts a live post sets it; for a scheduled post the
  `/api/cron/send-reminders` sweep sets it when the time arrives. NULL means not yet told. An
  academy-wide post is never fanned out and so stays NULL.

### `resources`

- class materials and resource links

### `resource_versions`

- version history for a resource (each edit keeps the prior file/link)

### `assignments`

- classwork and assessment definition
- `type` supports `homework`, `practice_sheet`, `evaluation`, `quiz`, `exam` (`ASSIGNMENT_TYPES`, migration 0071 updated by 0127)
- `expects_submission` distinguishes sat in-person work (false for evaluations, quizzes, exams) from submitted digital work (true for homeworks, practice sheets)
- `max_marks` is optional (nullable) for `homework` and `practice_sheet`, required for `evaluation`, `quiz`, and `exam`, and capped at `1`–`100` (`MIN_ASSIGNMENT_MARKS`–`MAX_ASSIGNMENT_MARKS`)
- scheduled assessments and coursework have 100% parity across surfaces: Calendar (via Calendar Composer tab and event detail modal with deep-links), Classwork (`/classroom/[id]/classwork`), Grading (`/assignments`), and Dashboard ("Upcoming exams" tile querying all sat assessment types)

### `submissions`

- student assignment submissions
- includes grading fields
- includes `is_active` for versioning / replacement semantics

### `comments`

- contextual discussion; the `entity_type` set (canonical here) is:
  - submissions
  - resources
  - meet links
  - announcements

### `attendance`

- per-class, per-student, per-session attendance records
- a mark belongs to a SESSION: `session_id` is NOT NULL and unique with `student_id`
  (migration 0094). `class_id` and `session_date` are retained because the RLS policies and
  the per-day reads use them, but they no longer identify the mark
- anything scoping to "the session a student attended" must join on `session_id`. Joining
  on `(class_id, session_date)` cannot tell two sessions on one date apart, which is how a
  student came to read a session they never attended (fixed in 0097)

### `attachments`

- custodial file records uploaded to academy-owned Drive storage, for submissions, resources, and announcements
- explicit lifecycle `pending` → `active` / `failed` / `deleted`; exactly one owner (see [ADR-0006](adr/0006-custodial-attachment-storage.md))

### `meet_links`

- per-class meeting links

### `tags`

- the shared tag vocabulary

### `entity_tags`

- tag assignments joining a tag to a tagged row (submission, resource, etc.)

## Messaging and notifications

### `conversations`

Purpose:

- direct and group conversation containers

Current model includes:

- `kind`
- `title`
- `last_message_at`
- `last_message_body`
- `last_message_sender_id`
- `direct_key`

### `conversation_participants`

Purpose:

- conversation membership
- unread watermark through `last_read_at`

### `messages`

Purpose:

- immutable thread messages

### `notifications`

Purpose:

- in-app notification feed
- self-readable notification records
- read-state updates only for end users

## Finance and organization

### `org_settings`

- organization-wide display, finance, and data-retention settings
- `cleanup_policy` (`jsonb`) records the admin Keep/Erase toggle (`true` = erase, `false` = keep) for each monthly-cleanup category (`timetable_slots`, `calendar_events`, `meet_links`, `reminders`, `announcements`, `notifications`), executed manually from Admin Settings; `last_cleanup_at` tracks the last run (migration 0128)

### `receipts`

- student-side finance documents
- `billing_period` ('YYYY-MM') records the month the document bills for, distinct from
  `issue_date` - September's fees are commonly issued in October. Deliberately NOT unique:
  one month may legitimately span several documents, so the app warns about a duplicate
  rather than the database refusing one (migration 0095)

### `receipt_lines`

- receipt line items

### `payslips`

- tutor and mentor payout documents
- `billing_period` as for `receipts` above

### `payslip_lines`

- payslip line items

### `billing_rates`

- one hourly rate per person: `fee_rate` (what a student pays) and `pay_rate` (what a
  tutor or mentor earns), each with its own `currency` (migration 0095)
- the input that lets a receipt or pay slip be generated from recorded class hours rather
  than typed in
- ADMIN TIER ONLY, in RLS and in the app. A rate is money data, not profile data: it lives
  in its own table precisely so it never rides along on the profile reads every persona
  performs, and nobody - including the person it prices - can read their own row

### `document_counters`

- atomic numbering support for finance documents

### `exchange_rates`

- admin-managed, effective-dated currency conversion rates (multi-currency finance, migration 0056)

## Workflow and operational tables

### `reminders`

- a person's own reminders, and reminders a tutor or mentor sets for a student (0086): `user_id` is
  whose reminder it is, `created_by` who wrote it - equal for a personal one
- `is_sent` (with `completed_at`) is the OWNER'S done tick; `notified_at` is the delivery marker the
  sweep stamps (0121, `/api/cron/send-reminders`). The two are independent - a delivered reminder is
  still outstanding until its owner ticks it

### `audit_log`

- privileged action tracking

### `timetable_slots`

- recurring timetable structure
- `timezone` (nullable) anchors each slot's wall-clock to its own IANA zone; `NULL` falls back to `org_settings.timezone`

### `calendar_events`

- dated event records

### `pending_emails`

- outbound email queue drained by a scheduled job, so notification email fan-out stays off the request path

### `rate_limit_counters`

- Postgres-backed counters for IP-keyed rate limiting of unauthenticated endpoints

## Helper-function model

The application relies on helper functions to keep app auth and RLS aligned.

Important families:

- current actor helpers
- self-active helpers
- class-scope helpers
- persona helpers
- admin authority helpers

Examples of important helpers:

- `current_profile_id()`
- `is_self_active(...)`
- `is_enrolled(...)`
- `teaches_class(...)`
- `mentors_student(...)`
- `user_has_persona(...)`
- `user_is_admin(...)`
- `is_active_admin()`

Important current rule:

- `is_active_admin()` is part of the unified admin authority model and must stay aligned with `user_is_admin(...)`

## Foreign keys and cascade behaviour

Referential integrity is enforced by foreign keys throughout; the `ON DELETE` behaviour of each follows one consistent policy:

- **CASCADE** for rows that are meaningless without their parent — a class's academic records, a submission's comments and attachments, a person's own participation (enrollments, personas, notifications, reminders).
- **SET NULL** for authorship/actor references and financial party links, so a deleted person never erases the receipts, payslips or audit trail they touched.
- **RESTRICT** for `attachments.uploaded_by`, so a profile that still owns custodial files cannot be deleted out from under them.

Two columns (`calendar_events.created_by`, `timetable_slots.tutor_id`) currently default to NO ACTION — see the review note in the inventory.

For the exhaustive per-column table and rationale (the FK count lives there), use:

- [fk-cascade-inventory.md](./fk-cascade-inventory.md)

## RLS model summary

The database trust boundary is RLS.

The broad access patterns are:

1. self-scoped read and limited self-update
2. class-scope access for tutors and enrolled students
3. relationship-scope access for mentors
4. admin-wide access where intended

For exact policy names and verification expectations, use:

- [rls-policy-inventory.md](./rls-policy-inventory.md)

## Important notes for future changes

1. Use the migration chain as truth, not older phase notes.
2. Keep schema changes and policy changes explicit and reviewable.
3. Update this document whenever:
   - a new table is added
   - helper-function authority changes
   - persona or capability support changes
   - a new user-facing domain is introduced
4. If a fully exhaustive table or function snapshot is needed later, add it as a separate generated or maintenance-heavy document rather than overloading this summary.

## Related

- [persona-model.md](./persona-model.md)
- [rls-policy-inventory.md](./rls-policy-inventory.md)
- [fk-cascade-inventory.md](./fk-cascade-inventory.md)
- [workflow-invariants.md](./workflow-invariants.md)
