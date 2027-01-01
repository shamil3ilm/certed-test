import { test, expect, type Page } from '@playwright/test'
import { SEED, loginAs as loginFresh, openTimesAndNotes } from './support'

// Access-control and scoping boundaries per persona: page redirects/404s, API
// role gates, and API class-scope gates (admin-any / tutor-own / global=admin).
// Mock mode bypasses database RLS, so this suite verifies the app-layer guards
// that must still behave correctly before the database boundary is involved.

// This suite re-logs-in as different roles within a single test, so always clear
// the prior session first. The login flow itself lives in ./support.
async function loginAs(page: Page, email: string) {
  await loginFresh(page, email, { clearCookies: true })
}

// Run fetch INSIDE the browser so cookies + host routing apply.
async function apiCall(
  page: Page,
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; data: unknown }> {
  return page.evaluate(
    async ({ method, path, body }) => {
      const res = await fetch(path, {
        method,
        headers: body ? { 'content-type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      })
      const json = await res.json().catch(() => null)
      return { status: res.status, data: json?.data ?? null }
    },
    { method, path, body },
  )
}

const evt = (class_id: string | null, title = 'x') => ({
  title,
  event_date: '2026-09-01',
  kind: 'event',
  class_id,
})

// ---------- Page-level ----------

async function assertAdminBlocked(page: Page, email: string) {
  await loginAs(page, email)
  for (const url of ['/admin/finance', '/admin/users']) {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 })
    await expect(page, `${url} must redirect ${email} away`).toHaveURL(/\/dashboard/)
  }
}

test('page -- student is blocked from admin areas', async ({ page }) => {
  await assertAdminBlocked(page, 'student@mock.test')
})

test('page -- tutor is blocked from admin areas', async ({ page }) => {
  await assertAdminBlocked(page, 'tutor@mock.test')
})

test('page -- a mentor can open a class their mentee is enrolled in (mentee-class full access)', async ({ page }) => {
  await loginAs(page, 'mentor@mock.test')
  await page.goto(`/classroom/${SEED.math}`, { waitUntil: 'domcontentloaded', timeout: 45000 })
  await expect(page, 'mentor has scoped class access -> no dashboard redirect').not.toHaveURL(/\/dashboard/)
})

test('page -- a mentor can open their mentees list (viewMentees success path)', async ({ page }) => {
  await loginAs(page, 'mentor@mock.test')
  await page.goto('/students', { waitUntil: 'domcontentloaded', timeout: 45000 })
  await expect(page, 'mentor holds viewMentees, so /students loads (no redirect)').toHaveURL(/\/students/)
})

// ---------- API role gate ----------

test('api -- a student cannot create a calendar event', async ({ page }) => {
  await loginAs(page, 'student@mock.test')
  const r = await apiCall(page, 'POST', '/api/events', evt(SEED.science))
  expect(r.status).toBe(403)
})

test('api -- a mentor CAN author content and create/delete calendar events for a mentee class, but not unmentored/global', async ({
  page,
}) => {
  await loginAs(page, 'mentor@mock.test')
  // 0129: a mentor holds full tutor-equivalent write powers in their mentees' classes,
  // including classwork content and calendar event deletes, while staying blocked on global
  // or unmentored classes.
  const menteeEvent = await apiCall(page, 'POST', '/api/events', evt(SEED.math, 'Mentor event'))
  expect(menteeEvent.status, 'event for the mentee class').toBe(201)
  const eventId = (menteeEvent.data as { id: string }).id
  const deletedEvent = await apiCall(page, 'DELETE', `/api/events/${eventId}`)
  expect(deletedEvent.status, 'mentor can delete event in mentee class').toBe(200)

  const menteeHw = await apiCall(page, 'POST', '/api/assignments', {
    class_id: SEED.math,
    title: 'Mentor homework',
    type: 'homework',
    due_date: '2026-09-01T10:00:00.000Z',
  })
  expect(menteeHw.status, 'assignment for the mentee class').toBe(200)

  const nonMenteeHw = await apiCall(page, 'POST', '/api/assignments', {
    class_id: 'c0000000-0000-4000-8000-000000000099',
    title: 'Unauthorized homework',
    type: 'homework',
    due_date: '2026-09-01T10:00:00.000Z',
  })
  expect(nonMenteeHw.status, 'unmentored class assignment is blocked').toBe(403)

  const global = await apiCall(page, 'POST', '/api/events', evt(null))
  expect(global.status, 'global event is admin-only').toBe(403)
})

// ---------- API class-scope gate ----------

test('api -- a tutor may create an event for a class they teach, but not a global one', async ({ page }) => {
  await loginAs(page, 'tutor@mock.test')
  const own = await apiCall(page, 'POST', '/api/events', evt(SEED.math, 'Doubt session'))
  expect(own.status, 'own-class event').toBe(201)
  const global = await apiCall(page, 'POST', '/api/events', evt(null, 'Global assembly'))
  expect(global.status, 'global event is admin-only').toBe(403)
})

test('api -- a global event is editable by admin only (tutor/student get 403)', async ({ page }) => {
  await loginAs(page, 'admin@mock.test')
  const created = await apiCall(page, 'POST', '/api/events', evt(null, 'Founders Assembly'))
  expect(created.status).toBe(201)
  const id = (created.data as { id: string }).id

  await loginAs(page, 'tutor@mock.test')
  expect((await apiCall(page, 'PATCH', `/api/events/${id}`, { title: 'hijack' })).status, 'tutor PATCH global').toBe(
    403,
  )

  await loginAs(page, 'student@mock.test')
  expect((await apiCall(page, 'PATCH', `/api/events/${id}`, { title: 'hijack' })).status, 'student PATCH global').toBe(
    403,
  )

  await loginAs(page, 'admin@mock.test')
  expect((await apiCall(page, 'PATCH', `/api/events/${id}`, { title: 'Founders Day' })).status, 'admin PATCH').toBe(200)
  expect((await apiCall(page, 'DELETE', `/api/events/${id}`)).status, 'admin DELETE').toBe(200)
})

test('e2e -- mentor holds full tutor-equivalent UI & superseding controls on mentee class', async ({ page }) => {
  await loginAs(page, 'mentor@mock.test')

  // Stream composer (announcements/meets) is available for the mentee class.
  await page.goto(`/classroom/${SEED.math}`, { waitUntil: 'domcontentloaded', timeout: 45000 })
  await expect(page.locator('form:has-text("Post to the class")')).toBeVisible()

  // Classwork: mentor can upload a document, create classwork, and edit/delete ANY document in mentee class.
  await page.goto(`/classroom/${SEED.math}/classwork`, { waitUntil: 'domcontentloaded', timeout: 45000 })
  await expect(page.locator('form:has-text("Upload a document")')).toBeVisible()
  await expect(page.locator('form:has-text("Create homework")')).toBeVisible()

  // Grading: mentor can open the class grading tab & individual assignment grading page.
  await page.goto(`/assignments/${SEED.asgMath}`, { waitUntil: 'domcontentloaded', timeout: 45000 })
  await expect(page.getByRole('button', { name: 'Save mark' }).first()).toBeVisible()

  // Attendance: mentor sees Private note and exam monitor selection.
  await page.goto(`/classroom/${SEED.math}/attendance`, { waitUntil: 'domcontentloaded', timeout: 45000 })
  await openTimesAndNotes(page, 0)
  await expect(page.getByLabel(/Private note/i).first()).toBeVisible()
})

test('e2e -- dual tutor+mentor keeps class-relative isolation across mentored vs unrelated classes', async ({
  page,
}) => {
  // Tessa (tutormentor@mock.test) mentors Sam in Math, does not mentor Sara or teach Science.
  await loginAs(page, 'tutormentor@mock.test')

  await page.goto(`/classroom/${SEED.math}/attendance`, { waitUntil: 'domcontentloaded', timeout: 45000 })
  await openTimesAndNotes(page, 0)
  await expect(page.getByLabel(/Private note/i).first()).toBeVisible()

  const deniedAssign = await apiCall(page, 'POST', '/api/assignments', {
    class_id: SEED.science,
    title: 'Cross-class unauthorized',
    type: 'homework',
    due_date: '2026-09-01T10:00:00.000Z',
  })
  expect(deniedAssign.status).toBe(403)

  const deniedEvent = await apiCall(page, 'POST', '/api/events', evt(SEED.science, 'Cross-class event'))
  expect(deniedEvent.status).toBe(403)
})

test('e2e -- sub_admin sees Class settings on People and cannot pick Academy-wide in Calendar; /messages?new=1 opens New chat', async ({
  page,
}) => {
  await loginAs(page, 'subadmin@mock.test')

  await page.goto(`/classroom/${SEED.math}/people`, { waitUntil: 'domcontentloaded', timeout: 45000 })
  await expect(page.getByRole('button', { name: 'Rename' })).toBeVisible()

  await page.goto('/calendar', { waitUntil: 'domcontentloaded', timeout: 45000 })
  await expect(page.locator('[data-tz]')).toBeVisible()
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Event / holiday' }).click()
  await expect(dialog.locator('option', { hasText: 'Academy-wide' })).toHaveCount(0)

  await loginAs(page, 'admin@mock.test')
  await page.goto(`/messages?new=1&to=${SEED.tutor}`, { waitUntil: 'domcontentloaded', timeout: 45000 })
  await expect(page.getByRole('dialog', { name: 'New chat' })).toBeVisible()
})
