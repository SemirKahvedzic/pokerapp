import type { MetadataRoute } from 'next';

import { siteOrigin } from '@/lib/seo';

/**
 * The three public doors, and nothing else - everything behind the sign-in is
 * `noindex`, and listing a page in a sitemap while telling Google not to index
 * it is just a contradiction to be reported in Search Console.
 *
 * No `priority` or `changeFrequency`: Google ignores both, and a number nobody
 * reads is a number that goes stale without anyone noticing.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  const origin = siteOrigin();
  return [
    { url: `${origin}/login` },
    { url: `${origin}/register` },
    { url: `${origin}/join` },
  ];
}
