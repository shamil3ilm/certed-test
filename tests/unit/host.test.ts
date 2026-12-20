import { describe, it, expect } from 'vitest'
import { resolveHost, resolvePortalUrl } from '@/lib/routing/host'

describe('resolveHost', () => {
  it('maps the app subdomain', () => {
    expect(resolveHost('app.certedacademia.com')).toBe('app')
    expect(resolveHost('app.localhost:3000')).toBe('app')
  })
  it('maps the marketing apex/www', () => {
    expect(resolveHost('certedacademia.com')).toBe('marketing')
    expect(resolveHost('www.certedacademia.com')).toBe('marketing')
  })
  it('treats bare localhost as marketing in dev', () => {
    expect(resolveHost('localhost:3000')).toBe('marketing')
  })
})

describe('resolvePortalUrl', () => {
  it('derives the local app subdomain URL on localhost or 127.0.0.1', () => {
    expect(resolvePortalUrl('localhost:3000')).toBe('http://app.localhost:3000')
    expect(resolvePortalUrl('127.0.0.1:3101', 'app.certedacademia.com')).toBe('http://app.127.0.0.1:3101')
  })

  it('uses configured APP_HOSTNAME over HTTPS on non-local hosts', () => {
    expect(resolvePortalUrl('www.certedacademia.com', 'app.certedacademia.com')).toBe('https://app.certedacademia.com')
    expect(resolvePortalUrl('certedacademia.com', 'https://app.certedacademia.com/', '/login')).toBe(
      'https://app.certedacademia.com/login',
    )
  })

  it('falls back to the canonical portal origin when APP_HOSTNAME is unset on non-local hosts', () => {
    expect(resolvePortalUrl('www.certedacademia.com', undefined)).toBe('https://app.certedacademia.com')
  })
})
