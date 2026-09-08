import type { Metadata } from 'next';

/**
 * Everything a crawler or a link unfurler reads, in one place.
 *
 * The app is an internal tool behind a sign-in, so almost none of it can be
 * indexed and none of it should be: a session room URL is a capability, and
 * `/invite/<token>` and `/join/<code>` are secrets in the path. Only the three
 * doors - sign in, register, join with a code - are public.
 *
 * That is why indexing is opt-in rather than opt-out. The root layout marks
 * the whole application `noindex, nofollow` and `pageMetadata` repeats it on
 * every page, so a page added later is private until someone says otherwise.
 * Forgetting to think about it keeps a page out of Google; the alternative
 * default would leak one in.
 */

export const SITE_NAME = 'Roarington Poker';

/** Used wherever a title needs to say what the product is, not just its name. */
export const SITE_TAGLINE = 'Planning Poker for engineering teams';

export const SITE_DESCRIPTION =
  'Run fast, focused Planning Poker sessions for your engineering team - hidden voting, live reveals and a record of every estimate.';

/**
 * The canonical origin, for `metadataBase`, canonical links, `og:image` and
 * `sitemap.xml` - all of which have to be absolute.
 *
 * Auth.js deliberately derives its origin from the request instead (see
 * DEPLOYMENT.md), and that is right for a redirect but wrong here: on Vercel
 * the request host can be a per-deployment preview domain, and a canonical URL
 * pointing at `pokerapp-a1b2c3.vercel.app` tells Google the preview is the
 * real site. So this is configured, with the production domain Vercel exposes
 * at build time as the fallback, and localhost when nothing is set at all.
 *
 * `NEXT_PUBLIC_APP_URL` rather than a name of this module's own choosing: the
 * variable already existed in the deployment, and two variables meaning the
 * same origin is how they end up disagreeing.
 *
 * Written as literal `process.env.X` member expressions because that is what
 * Next.js inlines at build time. The trailing slash matters: the configured
 * value ends in one, and `new URL()` would otherwise resolve every canonical
 * path against it and leave "//login".
 */
export function siteOrigin(): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL;
  if (configured) return configured.replace(/\/+$/, '');

  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  if (vercel) return `https://${vercel}`;

  return 'http://localhost:3000';
}

/**
 * The generated social image: `opengraph-image.tsx` renders at this size, and
 * every page points `og:image` at this path.
 *
 * Naming it in the metadata looks redundant next to the file convention, and
 * is not. Next.js merges metadata shallowly, so a page that sets `openGraph` -
 * which every page here does, to get an `og:title` of its own - replaces the
 * parent's `openGraph` wholesale and takes the inherited file-based image down
 * with it. The tag then simply does not appear. Found by reading the served
 * HTML rather than by reasoning about it.
 */
export const OG_IMAGE = {
  path: '/opengraph-image',
  width: 1200,
  height: 630,
} as const;

/** Alt text for the social image, and the fallback title that goes with it. */
export const OG_IMAGE_ALT = `${SITE_NAME} - ${SITE_TAGLINE}`;

export interface PageMetadataInput {
  /** Slotted into the root layout's `%s · Roarington Poker` template. */
  title: string;
  /** One sentence, under ~155 characters, describing this page and no other. */
  description: string;
  /**
   * Path from the site root, for the canonical link and `og:url`. Omitted by
   * the routes whose path carries a token or a session code: a canonical URL
   * for one of those either publishes the secret or points somewhere that does
   * not exist, and a page nobody may index has no use for one anyway.
   */
  path?: string;
  /** Opt in to being crawled. Only the sign-in, register and join pages do. */
  indexable?: boolean;
}

/**
 * Page metadata with the title, description, canonical link and Open Graph
 * tags derived from one another, so the three cannot disagree.
 *
 * The Open Graph title is spelled out in full rather than left to inherit:
 * `og:title` does not go through the title template, so a page that sets only
 * `title` would unfurl in Slack as a bare "Dashboard".
 */
export function pageMetadata({
  title,
  description,
  path,
  indexable = false,
}: PageMetadataInput): Metadata {
  return {
    title,
    description,
    ...(path ? { alternates: { canonical: path } } : {}),
    openGraph: {
      type: 'website',
      siteName: SITE_NAME,
      title: `${title} · ${SITE_NAME}`,
      description,
      ...(path ? { url: path } : {}),
      images: [
        {
          url: OG_IMAGE.path,
          width: OG_IMAGE.width,
          height: OG_IMAGE.height,
          alt: OG_IMAGE_ALT,
        },
      ],
    },
    robots: indexable ? { index: true, follow: true } : { index: false, follow: false },
  };
}
