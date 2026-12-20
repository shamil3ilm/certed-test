type HostKind = 'app' | 'marketing'

/** Decides whether a request belongs to the app subdomain or the marketing site. */
export function resolveHost(hostHeader: string | null | undefined): HostKind {
  const host = (hostHeader ?? '').toLowerCase().split(':')[0]
  if (host.startsWith('app.')) return 'app'
  return 'marketing'
}

/**
 * Resolves the portal entry URL for explicit links on the marketing `/app` page.
 * Mirrors local `app.` subdomain routing (`http://app.<host>`), uses `APP_HOSTNAME`
 * in deployed environments (`https://<APP_HOSTNAME>`), and falls back to the canonical
 * portal origin (`https://app.certedacademia.com`) when `APP_HOSTNAME` is unset on a
 * marketing host (since the marketing host does not forward `/login` to the portal).
 */
export function resolvePortalUrl(hostHeader: string | null | undefined, appHostname?: string, pathname = '/'): string {
  const normalizedPath = pathname === '/' ? '' : pathname.startsWith('/') ? pathname : `/${pathname}`
  const host = (hostHeader ?? '').trim()
  const bareHostName = host.split(':')[0].toLowerCase()
  const isLocal =
    bareHostName === 'localhost' ||
    bareHostName === '127.0.0.1' ||
    bareHostName.startsWith('app.localhost') ||
    bareHostName.startsWith('app.127.0.0.1')

  if (isLocal && host) {
    return `http://app.${host.replace(/^app\./i, '')}${normalizedPath}`
  }

  const configuredAppHost = appHostname
    ?.trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/+$/, '')
  if (configuredAppHost) {
    return `https://${configuredAppHost}${normalizedPath}`
  }

  return `https://app.certedacademia.com${normalizedPath}`
}
