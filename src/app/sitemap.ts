import type { MetadataRoute } from 'next'
import { BLOG_POSTS } from '@/lib/content/blog-posts'
import { isIndexableHost } from '@/lib/routing/public-host'

const SITE = 'https://www.certedacademia.com'

// Decided at REQUEST time (matching robots.ts), because the answer depends on the host the
// request arrived on rather than on anything known at build.
export const dynamic = 'force-dynamic'

/** The publicly indexable static marketing routes. */
const STATIC_PUBLIC_PATHS = ['', '/about', '/classes', '/contact', '/blogs', '/classroom']

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // A host that is not the canonical public one has no public pages to offer a crawler, and
  // listing production's URLs from a staging host would only invite confusion about which is
  // authoritative. robots.ts disallows everything on those hosts for the same reason.
  if (!(await isIndexableHost())) return []
  const staticEntries: MetadataRoute.Sitemap = STATIC_PUBLIC_PATHS.map((path) => ({
    url: `${SITE}${path}`,
    changeFrequency: 'weekly',
    priority: path === '' ? 1 : 0.7,
  }))
  const blogEntries: MetadataRoute.Sitemap = BLOG_POSTS.map((post) => ({
    url: `${SITE}/blogs/${post.slug}`,
    lastModified: new Date(post.date),
    changeFrequency: 'monthly',
    priority: 0.7,
  }))
  return [...staticEntries, ...blogEntries]
}
