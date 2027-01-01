# Database SQL

This folder contains the database source material for the application.

There are two SQL surfaces here, with different responsibilities:

| Path                            | Purpose                                                       | Authoritative               |
| ------------------------------- | ------------------------------------------------------------- | --------------------------- |
| `migrations/*.sql`              | Sequential upgrade path for real environments                 | Yes                         |
| `rebuild/0000_full_rebuild.sql` | Single-run fresh-build snapshot of the intended end state     | No, derived from migrations |
| `provision/*.sql`               | Prepare, verify and complete that snapshot, for a NEW project | No, see provision/README.md |

## Source of truth

The source of truth is always:

- `supabase/migrations`

Never change the meaning of an already-applied migration.

## Regenerating the rebuild snapshot

`rebuild/0000_full_rebuild.sql` is a `pg_dump` of the fully migrated schema, not a hand-maintained file. Regenerate it after adding migrations, from a database that has the whole chain applied:

```bash
supabase db reset
npm run db:rebuild-snapshot
```

Then commit the snapshot alongside the migrations it reflects.

## Current migration chain

The chain starts at `0001_foundation.sql`. The current end is always the highest-numbered file in this directory.

## Current identity and authorization model

Identity:

- `profiles.role` is the fixed account identity
- current role values:
  - `admin`
  - `sub_admin`
  - `tutor`
  - `mentor`
  - `student`

Authorization:

- `persona_assignments` is the authorization model
- global personas are kept aligned with the fixed identity model
- scoped personas are used for relationship-based access such as mentorship
- capability overrides layer on top of persona defaults

## Important rules

1. Every schema, RLS, helper-function, or index change must start as a new numbered migration.
2. The rebuild SQL must be updated to reflect the end state of the migration chain.
3. RLS and helper functions must stay consistent with the app-layer capability and persona model.
4. Verification docs must be updated when policies or schema change.

## Current notable migration groups

- `0014` to `0017`: persona model introduction and hardening
- `0018` to `0024`: messaging, capability overrides, mentor support, and authorization hardening
- `0025` to `0034`: persona uniqueness, atomic assignment edits, hot-path indexes, schema consistency, and RPC hardening
- `0035` to `0044`: assignment deadline enforcement, mentor/class authority, messaging activity hardening, comments, and announcement attachments
- `0045` to `0051`: document management, attendance working hours, document versions, shared rate limits, audit indexing, and notification retention
- `0052` to `0055`: one-active-student enforcement, session feedback, tags, and tag-entity RLS hardening
- `0056` to `0060`: admin-managed multi-currency conversion, custodial attachment storage, the pending-emails delivery queue, audit-log retention, and per-slot timetable timezones
- `0061` to `0065`: exam calendar kind, assignment-owned attachments, dead-column cleanup, the `subjects` master + richer profile details, and profile self-service grants
- `0066` to `0072`: atomic email-queue claim, submission deadlines enforced in the DB, student session feedback, an RLS health check, staff-private session notes, assignment types, and PII minimisation (dropping gender/address)
- `0073` to `0078`: `consents`, assignment `ends_at`, legacy exam-event migration, `guardians`, re-audit feedback + function grants, and `mentee_notes`
- `0079` to `0085`: splitting `teaches_class_write` (tutor-only content writes) from `teaches_class`, write-scope grant hardening, link-scheme CHECKs, mentor calendar write authority with no hard delete, and attendance-scoped session reads
- `0086` to `0091`: assigned reminders, a mentee-note length bound, profile erasure, audit metadata, round-5 RLS hardening, and the teaching-hours index
- `0092` to `0098`: sub-admin class authority, several recorded sessions per day, attendance re-keyed onto the session it belongs to, hourly rates + the billed month behind hours-derived receipts/pay slips, a fail-closed function-EXECUTE sweep (a re-signed function is a NEW object and arrives granted to anon), student session access scoped to the session rather than the date, and real org contact defaults
- `0099` to `0104`: notification deep links + attendance bound to its session, billing integrity with consent withdrawal, session-integrity triggers and rate-limit retention, hours attestation, an analytics SUM pushdown, and a per-session `subject_id` with the indexes the filtered session list needs
- `0105` to `0106`: an enrolment-count pushdown, and dropping the unused `finance_totals`
- `0107` to `0113`: integrity as single transactions — a student takes a subject in one live class; mentorship, account lifecycle, tutor assignment, billing issue, submission/attachment, invite and FX re-pricing writes each become one guarded transaction; a custodial document is visible only once its file is live
- `0114` to `0117`: database-enforced rules — nothing is added to an archived class, a revoked student is never enrolled, a month a live receipt or pay slip bills is locked, and one capability override per person, capability and scope
- `0118` to `0119`: function grants restored for `authenticated`, and `service_role` granted every function in `public`, including future ones
- `0120` to `0122`: a student always has a mentor, reminders are actually delivered, and assignment due dates notify the people they are due from
- `0125`: a person can mute the kinds of notice they do not want (`notification_mutes`)
- `0123` to `0124`: a session has a type (`regular`, `demo`, `exam`) and an exam can name its monitor (the tutor double-booking rule exempts an exam someone else monitors); a scheduled announcement tells its class when it goes live
- `0126`: pay follows the worker (`session_pay_worker`: an exam is paid to its monitor and a demo is paid to nobody)
- `0127`: assignment classwork types updated to `homework`, `practice_sheet`, `evaluation`, `quiz`, `exam`
- `0128`: monthly cleanup policy and last cleanup timestamp on `org_settings`
- `0129`: extend `teaches_class_write` with `mentors_class` so mentors hold full tutor-equivalent write access and superseding class capabilities for their mentees' classes
- `0130`: harden `comments_read` and `comments_insert` RLS so students cannot read/comment on `staff`-only documents, inactive meets, or scheduled/expired announcements

## Related

- [../docs/schema-reference.md](../docs/schema-reference.md)
- [../docs/rls-policy-inventory.md](../docs/rls-policy-inventory.md)
- [../docs/persona-model.md](../docs/persona-model.md)
- [../docs/setup-guide.md](../docs/setup-guide.md)
