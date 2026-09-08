import type { MetadataRoute } from 'next';

import { siteOrigin } from '@/lib/seo';

/**
 * What a crawler may fetch.
 *
 * `noindex` on the pages themselves is the control that keeps the application
 * out of search results; this file is about the fetching, which matters for
 * its own reasons. Opening a session room subscribes to a stream and marks a
 * participant present, and an invite or join URL carries a token in the path
 * that has no business in a crawl log or a referrer header. A crawler has no
 * reason to pull any of it.
 *
 * `/icon` and `/opengraph-image` stay crawlable: an unfurler that cannot fetch
 * the image shows an empty card.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: ['/', '/login', '/register', '/join'],
        disallow: [
          '/api/',
          '/admin',
          '/analytics',
          '/dashboard',
          '/history',
          '/invite/',
          '/join/',
          '/session/',
          '/sessions',
          '/settings',
          '/teams',
        ],
      },
    ],
    sitemap: `${siteOrigin()}/sitemap.xml`,
  };
}
