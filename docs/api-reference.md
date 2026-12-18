# API route reference

Every route under `src/app/api`. "Guard" is the primary access check at the entry point; most reads are additionally scoped by RLS, and class-scoped writes re-check class authority inside the service. Authenticated guards use `requireCapabilityApi(...)`.

> **Two surfaces, two sets of rules.** Everything below is the **internal** surface: it authenticates by cookie session, serves the web app from the same deployment, and may therefore change freely — it carries no contract with anyone. The mobile apps will get a **separate** `/api/v1`, authenticating by bearer token, which is versioned and additive-only because shipped app builds live on phones for months and cannot be updated in step with the server. Nothing here is moving under `/api/v1`, and only `/api/v1` becomes bearer-reachable: these routes were designed for a cookie world and must not be opened to tokens without review. See [adr/0007](adr/0007-mobile-apps-expo-and-api-v1.md).
>
> Cron routes are the existing exception — they authenticate with `CRON_SECRET` as a bearer token, through the single guard in `src/lib/api/cron-auth.ts`.

## Authenticated (app host)

| Route                              | Method(s)     | Guard                                                                                                                                                         |
| ---------------------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/api/assignments`                 | POST          | `manageClassContent`                                                                                                                                          |
| `/api/calendar`                    | GET           | `viewCalendar`                                                                                                                                                |
| `/api/events`                      | GET, POST     | `viewCalendar` (read) / `manageCalendar` (write)                                                                                                              |
| `/api/events/[id]`                 | PATCH, DELETE | `manageCalendar`                                                                                                                                              |
| `/api/timetable`                   | GET, POST     | `viewCalendar` (read) / `manageCalendar` (write)                                                                                                              |
| `/api/timetable/[id]`              | PATCH, DELETE | `manageCalendar`                                                                                                                                              |
| `/api/resources/[id]/download`     | GET           | `viewClasses` + per-document `canDocument('download')`; per-user rate limit; Drive-host allowlist; skips speculative prefetches                               |
| `/api/attachments`                 | POST          | active session (`requireActiveProfileApi`); per-user upload rate limit; per-owner permission (own submission / `canDocument('upload')` / announcement author) |
| `/api/attachments/[id]/download`   | GET           | `viewClasses` + per-document access check; per-user rate limit; streams the bytes (file stays private, no public link)                                        |
| `/api/reports/[type]/[studentId]`  | GET           | report access check + rate limit; `?format=html\|pdf`                                                                                                         |
| `/api/report-card/[studentId]/pdf` | GET           | report access check + rate limit                                                                                                                              |
| `/api/payslips`                    | POST          | finance capability (via `@/lib/finance/handlers`)                                                                                                             |
| `/api/payslips/draft`              | GET, POST     | finance capability                                                                                                                                            |
| `/api/payslips/[id]/pdf`           | GET           | finance capability                                                                                                                                            |
| `/api/payslips/[id]/void`          | POST          | finance capability + rate limit                                                                                                                               |
| `/api/payslips/export`             | GET           | finance capability + rate limit                                                                                                                               |
| `/api/receipts`                    | POST          | finance capability                                                                                                                                            |
| `/api/receipts/draft`              | GET, POST     | finance capability                                                                                                                                            |
| `/api/receipts/[id]/pdf`           | GET           | finance capability                                                                                                                                            |
| `/api/receipts/[id]/void`          | POST          | finance capability + rate limit                                                                                                                               |
| `/api/receipts/export`             | GET           | finance capability + rate limit                                                                                                                               |
| `/api/teaching-hours/export`       | GET           | `manageClasses` (export monthly teaching hours CSV)                                                                                                           |
| `/api/logout`                      | POST          | active session                                                                                                                                                |

## Public and infrastructure

| Route                             | Method(s) | Guard                                                                                                                      |
| --------------------------------- | --------- | -------------------------------------------------------------------------------------------------------------------------- |
| `/api/contact`                    | POST      | none (public form) - shared IP rate limit + honeypot                                                                       |
| `/api/health`                     | GET       | none - trivial DB read for an uptime pinger                                                                                |
| `/api/cron/keepalive`             | GET       | `CRON_SECRET` (fails closed)                                                                                               |
| `/api/cron/drain-emails`          | GET       | `CRON_SECRET` (fails closed) - sends queued `pending_emails`                                                               |
| `/api/cron/reconcile-attachments` | GET       | `CRON_SECRET` (fails closed) - sweeps orphaned uploads                                                                     |
| `/api/cron/queue-health`          | GET       | `CRON_SECRET` (fails closed) - alarms on a stalled queue                                                                   |
| `/api/cron/reconcile-consents`    | GET       | `CRON_SECRET` (fails closed) - retries a failed consent write                                                              |
| `/api/cron/send-reminders`        | GET       | `CRON_SECRET` (fails closed) - reminders that are due, work due tomorrow, and announcements whose publish time has arrived |
| `/api/dev/login`                  | GET, POST | dev/mock only - no-op unless mock mode                                                                                     |
| `/api/dev/logout`                 | GET       | dev/mock only                                                                                                              |

The public routes above are the allowlist in [`src/lib/routing/public-paths.ts`](../src/lib/routing/public-paths.ts); everything else on the app host requires a session (middleware) and a capability (the route/page guard).

## Internal APIs are not pages

`src/proxy.ts` decides by **what the client asked for**, not by path prefix.

A GET navigation (`Sec-Fetch-Mode: navigate`, or `Accept: text/html`) to a route under
`/api/` that is not declared navigable is rewritten to the app's not-found UI — whether or
not the visitor is signed in, because an authenticated navigation to `/api/receipts` would
otherwise render the raw payload in the browser. A redirect to `/login` would be a worse
answer: it implies the page exists behind a sign-in.

Programmatic callers send neither header, so `fetch`/XHR keeps the machine-readable
envelope (`401 {"success":false,...,"code":"UNAUTHORIZED"}`) it can act on.

The method check is load-bearing: a `<form method="post">` submit _also_ sends
`Sec-Fetch-Mode: navigate`, so only a **GET** navigation counts — otherwise the sign-out
form post would be rewritten and signing out would break.

Routes a browser may legitimately open are declared in `BROWSER_NAVIGABLE_API`
(`src/lib/routing/public-paths.ts`): attachment and resource downloads, receipt/pay-slip
PDFs and CSV exports, the teaching-hours CSV export, the report card, and
`/api/reports/[type]/[studentId]`. Matched by pattern, not prefix, so `/api/receipts/x/pdfx` does not qualify.

Verified against a running build: a navigation to `/api/receipts` returns **404** with the
app's not-found page; the same URL fetched returns **401** with the JSON envelope.
