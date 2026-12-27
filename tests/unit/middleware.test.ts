import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/supabase/middleware', () => ({ updateSession: vi.fn() }))
vi.mock('@/lib/routing/host', () => ({ resolveHost: vi.fn(() => 'app') }))

import { proxy } from '@/proxy'
import { updateSession } from '@/lib/supabase/middleware'
import { resolveHost } from '@/lib/routing/host'

const ENV = process.env
const req = (path: string, host = 'app.local') => new NextRequest(`https://${host}${path}`, { headers: { host } })
const location = (res: Response) => res.headers.get('location')
/** A top-level browser navigation: what the address bar, a bookmark or a stale link sends.
 *  `req()` above deliberately sends neither header, so it still models a fetch caller. */
const nav = (path: string, host = 'app.local') =>
  new NextRequest(`https://${host}${path}`, {
    headers: { host, 'sec-fetch-mode': 'navigate', accept: 'text/html' },
  })

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(resolveHost).mockReturnValue('app')
  process.env = {
    ...ENV,
    NEXT_PUBLIC_SUPABASE_URL: 'http://mock.local',
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'mock-anon',
    PORTAL_ONLY: '1', // force the app host so we exercise the auth gate directly
  }
})
afterEach(() => {
  process.env = ENV
})

describe('middleware auth gate', () => {
  it('stays dormant (passes through) until Supabase env is configured', async () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL
    const res = await proxy(req('/dashboard'))
    expect(res.status).toBe(200)
    expect(location(res)).toBeNull()
    expect(updateSession).not.toHaveBeenCalled()
  })

  it('redirects an unauthenticated user off a protected path to /login', async () => {
    vi.mocked(updateSession).mockResolvedValue(null as any)
    const res = await proxy(req('/dashboard'))
    expect(location(res)).toMatch(/\/login$/)
  })

  it('lets an authenticated user reach a protected path', async () => {
    vi.mocked(updateSession).mockResolvedValue({ id: 'u1' } as any)
    const res = await proxy(req('/dashboard'))
    expect(res.status).toBe(200)
    expect(location(res)).toBeNull()
  })

  it('lets an unauthenticated user reach an EXACT public path', async () => {
    vi.mocked(updateSession).mockResolvedValue(null as any)
    const res = await proxy(req('/login'))
    expect(res.status).toBe(200)
    expect(location(res)).toBeNull()
  })

  it('does NOT treat a public look-alike as public', async () => {
    vi.mocked(updateSession).mockResolvedValue(null as any)
    const res = await proxy(req('/loginx'))
    expect(location(res)).toMatch(/\/login$/)
  })

  it('bounces an authenticated user off /login to the dashboard', async () => {
    vi.mocked(updateSession).mockResolvedValue({ id: 'u1' } as any)
    const res = await proxy(req('/login'))
    expect(location(res)).toMatch(/\/dashboard$/)
  })

  it('routes root by auth state', async () => {
    vi.mocked(updateSession).mockResolvedValue(null as any)
    expect(location(await proxy(req('/')))).toMatch(/\/login$/)
    vi.mocked(updateSession).mockResolvedValue({ id: 'u1' } as any)
    expect(location(await proxy(req('/')))).toMatch(/\/dashboard$/)
  })

  it('lets a public API sub-route under a prefix through (/api/cron/keepalive)', async () => {
    vi.mocked(updateSession).mockResolvedValue(null as any)
    const res = await proxy(req('/api/cron/keepalive'))
    expect(res.status).toBe(200)
    expect(location(res)).toBeNull()
  })

  it('answers an unauthenticated API write with a 401 JSON, not an HTML /login redirect', async () => {
    vi.mocked(updateSession).mockResolvedValue(null as any)
    const res = await proxy(req('/api/receipts'))
    expect(res.status).toBe(401)
    expect(location(res)).toBeNull() // not a redirect
    expect(res.headers.get('content-type')).toMatch(/application\/json/)
    await expect(res.json()).resolves.toEqual({
      success: false,
      error: expect.any(String),
      code: 'UNAUTHORIZED',
    })
  })

  it('carries the refreshed session cookies + CSP header across a redirect', async () => {
    // updateSession rotates the Supabase token and writes it onto the response; a
    // redirect that discarded it would leave the browser holding the old token and
    // log the user out on the next request.
    vi.mocked(updateSession).mockImplementation(async (_req, res: any) => {
      res.cookies.set('sb-access-token', 'refreshed', { path: '/' })
      return null
    })
    const res = await proxy(req('/dashboard'))
    expect(location(res)).toMatch(/\/login$/) // it IS the redirect branch
    expect(res.cookies.get('sb-access-token')?.value).toBe('refreshed') // ...and it kept the cookie
    expect(res.headers.get('content-security-policy')).toBeTruthy() // ...and the CSP header
  })
})

describe('middleware host routing', () => {
  it('redirects a marketing path off the app host to the marketing host, except portal /classroom', async () => {
    process.env.PORTAL_ONLY = '0'
    process.env.MARKETING_HOSTNAME = 'marketing.example'
    vi.mocked(resolveHost).mockReturnValue('app')
    vi.mocked(updateSession).mockResolvedValue(null as any)
    const res = await proxy(req('/about'))
    expect(location(res)).toContain('marketing.example')

    const appClassroomRes = await proxy(req('/classroom'))
    expect(location(appClassroomRes)).toMatch(/\/login$/)
    expect(updateSession).toHaveBeenCalled()

    const internalRes = await proxy(req('/online-classroom'))
    expect(internalRes.status).toBe(404)
    expect(location(internalRes)).toBeNull()
  })

  it('serves /classroom in place on the marketing host and returns 404 for /online-classroom', async () => {
    process.env.PORTAL_ONLY = '0'
    process.env.APP_HOSTNAME = 'app.example'
    vi.mocked(resolveHost).mockReturnValue('marketing')
    const res = await proxy(req('/classroom', 'marketing.example'))
    expect(res.status).toBe(200)
    expect(location(res)).toBeNull()
    expect(res.headers.get('x-middleware-rewrite') ?? '').toMatch(/\/online-classroom$/)

    const navDirect = await proxy(nav('/online-classroom', 'marketing.example'))
    expect(location(navDirect)).toBeNull()
    expect(navDirect.headers.get('x-middleware-rewrite') ?? '').toMatch(/_not-found/)

    const fetchDirect = await proxy(req('/online-classroom', 'marketing.example'))
    expect(location(fetchDirect)).toBeNull()
    expect(fetchDirect.status).toBe(404)
  })

  it('never redirects unknown or portal paths off the marketing host to the app host', async () => {
    process.env.PORTAL_ONLY = '0'
    process.env.APP_HOSTNAME = 'app.example'
    vi.mocked(resolveHost).mockReturnValue('marketing')
    for (const path of ['/unknown', '/portal', '/login', '/dashboard']) {
      const navRes = await proxy(nav(path, 'marketing.example'))
      expect(location(navRes)).toBeNull()
      expect(navRes.headers.get('x-middleware-rewrite') ?? '').toMatch(/_not-found/)

      const fetchRes = await proxy(req(path, 'marketing.example'))
      expect(location(fetchRes)).toBeNull()
      expect(fetchRes.status).toBe(404)
    }
  })

  it('allows Vercel analytics paths in place on the marketing host', async () => {
    process.env.PORTAL_ONLY = '0'
    process.env.APP_HOSTNAME = 'app.example'
    vi.mocked(resolveHost).mockReturnValue('marketing')
    const res = await proxy(req('/_vercel/insights/view', 'marketing.example'))
    expect(res.status).toBe(200)
    expect(location(res)).toBeNull()
  })
})

describe('middleware health check hardening', () => {
  it('serves health paths on marketing host in place without cross-host redirect', async () => {
    process.env.PORTAL_ONLY = '0'
    process.env.APP_HOSTNAME = 'app.example'
    vi.mocked(resolveHost).mockReturnValue('marketing')
    const res = await proxy(req('/api/health', 'marketing.example'))
    expect(res.status).toBe(200)
    expect(location(res)).toBeNull()
  })

  it('bypasses updateSession on app host for /api/health and sub-paths', async () => {
    for (const path of ['/api/health', '/api/health/live', '/api/health/ready']) {
      vi.mocked(updateSession).mockClear()
      const res = await proxy(req(path))
      expect(res.status).toBe(200)
      expect(location(res)).toBeNull()
      expect(updateSession).not.toHaveBeenCalled()
    }
  })

  it('answers cloud probe on root with 200 OK, not 307 redirect', async () => {
    vi.mocked(updateSession).mockResolvedValue(null as any)
    const probeReq = new NextRequest('https://app.local/', {
      headers: { host: 'app.local', 'user-agent': 'ReadyForRequest/1.0 (Cloud Infrastructure Probe)' },
    })
    const res = await proxy(probeReq)
    expect(res.status).toBe(200)
    expect(location(res)).toBeNull()
    await expect(res.json()).resolves.toEqual({ ok: true, status: 'healthy', probe: true })
  })

  it('stamps universal x-request-id on downstream and response headers', async () => {
    vi.mocked(updateSession).mockResolvedValue(null as any)
    const res = await proxy(req('/login'))
    expect(res.headers.get('x-request-id')).toMatch(/^req_/)
  })

  it('does NOT rewrite browser navigation to /api/health to _not-found', async () => {
    const res = await proxy(nav('/api/health'))
    expect(res.headers.get('x-middleware-rewrite')).toBeNull()
  })
})

/**
 * An internal API is not a page.
 *
 * The gate used to decide by PATH PREFIX: anything under /api/ got the machine-readable 401
 * envelope. That is right for a fetch caller and wrong for a person, who reaches these by
 * typing, bookmarking or following a stale link and gets raw JSON in the browser - including
 * an authenticated one, who would see the actual payload rather than an error.
 *
 * The split is now what the CLIENT ASKED FOR, so both audiences keep the answer they need.
 */
describe('middleware: internal APIs are not navigable', () => {
  it('answers a browser navigation to an internal API with the not-found UI, not JSON', async () => {
    vi.mocked(updateSession).mockResolvedValue({ id: 'u1' } as any)
    const res = await proxy(nav('/api/receipts'))
    expect(res.headers.get('x-middleware-rewrite') ?? '').toMatch(/_not-found/)
    expect(location(res)).toBeNull() // not a redirect to /login - the page does not exist
  })

  it('applies whether or not the visitor is signed in', async () => {
    // A redirect to /login would imply the page exists behind a sign-in. It does not.
    vi.mocked(updateSession).mockResolvedValue(null as any)
    const res = await proxy(nav('/api/receipts'))
    expect(res.headers.get('x-middleware-rewrite') ?? '').toMatch(/_not-found/)
  })

  it('still lets a browser open a download, PDF or CSV export', async () => {
    vi.mocked(updateSession).mockResolvedValue({ id: 'u1' } as any)
    for (const path of [
      '/api/receipts/abc/pdf',
      '/api/payslips/export',
      '/api/resources/abc/download',
      '/api/attachments/abc/download',
      '/api/report-card/abc/pdf',
      '/api/reports/progress/abc',
    ]) {
      const res = await proxy(nav(path))
      expect(res.headers.get('x-middleware-rewrite'), `${path} must stay reachable`).toBeNull()
    }
  })

  it('lets a browser navigate to the dev sign-out - a GET that redirects to /login', async () => {
    // Mock mode signs out by NAVIGATING to this route; the E2E helpers do exactly that between
    // personas. Rewriting it to not-found leaves the session signed in, so the next sign-in
    // lands on the dashboard instead of the login form and every persona switch times out.
    vi.mocked(updateSession).mockResolvedValue({ id: 'u1' } as any)
    const res = await proxy(nav('/api/dev/logout'))
    expect(res.headers.get('x-middleware-rewrite')).toBeNull()
  })

  it('leaves the programmatic contract alone - fetch still gets the 401 envelope', async () => {
    // req() sends no navigation headers, so it models fetch/XHR.
    vi.mocked(updateSession).mockResolvedValue(null as any)
    const res = await proxy(req('/api/receipts'))
    expect(res.status).toBe(401)
    expect(res.headers.get('x-middleware-rewrite')).toBeNull()
  })

  it('does NOT treat a form POST as a navigation (this would break signing out)', async () => {
    // A <form method="post"> submit also sends Sec-Fetch-Mode: navigate. Keying on the mode
    // alone would 404 the sign-out post.
    vi.mocked(updateSession).mockResolvedValue({ id: 'u1' } as any)
    const post = new NextRequest('https://app.local/api/logout', {
      method: 'POST',
      headers: { host: 'app.local', 'sec-fetch-mode': 'navigate', accept: 'text/html' },
    })
    const res = await proxy(post)
    expect(res.headers.get('x-middleware-rewrite')).toBeNull()
  })

  it('sends an expired Sign out to /login instead of rendering a JSON envelope', async () => {
    // The session is already gone by the time the form posts (idle logout, another tab, an
    // expired cookie). A browser renders whatever comes back, so the 401 envelope BECAME the
    // page - the raw {"code":"UNAUTHORIZED"} seen at /api/logout.
    vi.mocked(updateSession).mockResolvedValue(null as any)
    const post = new NextRequest('https://app.local/api/logout', {
      method: 'POST',
      headers: { host: 'app.local', 'sec-fetch-dest': 'document', 'sec-fetch-mode': 'navigate', accept: 'text/html' },
    })
    const res = await proxy(post)
    // 303, not 307: a preserved method would re-POST to /login, a page route answering 405.
    expect(res.status).toBe(303)
    expect(location(res)).toBe('https://app.local/login')
    expect(res.headers.get('content-type') ?? '').not.toContain('application/json')
  })

  it('still answers a fetch POST with the machine-readable 401', async () => {
    // No navigation headers: nothing renders this, so the envelope is what the caller needs.
    vi.mocked(updateSession).mockResolvedValue(null as any)
    const res = await proxy(
      new NextRequest('https://app.local/api/logout', { method: 'POST', headers: { host: 'app.local' } }),
    )
    expect(res.status).toBe(401)
  })
})
