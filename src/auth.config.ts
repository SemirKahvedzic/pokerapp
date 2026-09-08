import type { JWT } from '@auth/core/jwt';
import type { NextAuthConfig, Session, User } from 'next-auth';

import { GlobalRole } from '@/generated/prisma/enums';

/**
 * Edge-safe half of the Auth.js configuration.
 *
 * Middleware runs on the Edge runtime, which cannot load the native argon2
 * binding or the Prisma driver. This file therefore contains no providers and
 * no adapter - only the parts middleware needs to read a JWT - and the full
 * configuration in src/auth.ts extends it.
 */

/**
 * Routes reachable without signing in.
 *
 * `/api/health` is here because an uptime check and a deploy verification step
 * have no credentials. It reports only whether the database is reachable.
 *
 * The last four are for machines that will never sign in: Googlebot fetching
 * the sitemap, and Slack or LinkedIn fetching the sharing image and the icon
 * when someone pastes a link. Behind the guard they answered 307 to a login
 * page, which means an empty unfurl card and a sitemap Search Console reports
 * as unreachable. Each is a fixed path - listing them as prefixes would make
 * `/iconography` public too.
 */
const PUBLIC_ROUTES = [
  '/',
  '/login',
  '/register',
  '/join',
  '/demo',
  '/api/health',
  '/robots.txt',
  '/sitemap.xml',
  '/opengraph-image',
  '/icon',
  '/apple-icon',
] as const;

/**
 * Route prefixes that are public, e.g. joining a session by link.
 *
 * `/invite/` is here for the same reason `/join/` is, and more sharply: the
 * person following a team invite may have no account at all, so redirecting
 * them to sign in is a dead end rather than a detour. The page itself decides
 * what to show them, and the token is verified there.
 */
const PUBLIC_PREFIXES = ['/join/', '/invite/', '/api/auth/'] as const;

export function isPublicRoute(pathname: string): boolean {
  if ((PUBLIC_ROUTES as readonly string[]).includes(pathname)) return true;
  return PUBLIC_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

export const authConfig = {
  pages: {
    signIn: '/login',
    error: '/login',
  },
  session: {
    strategy: 'jwt',
    maxAge: 60 * 60 * 24 * 30, // 30 days
    updateAge: 60 * 60 * 24, // refresh the cookie at most once a day
  },
  // Providers are added in src/auth.ts; middleware only verifies the token.
  providers: [],
  // Parameters are annotated explicitly rather than relying on inference:
  // NextAuthConfig types `callbacks` as an intersection with a union member,
  // which widens the inferred `token` to an index-signature lookup and loses
  // the augmented JWT claims.
  callbacks: {
    jwt({ token, user }: { token: JWT; user?: User | null }) {
      if (user?.id) {
        token.id = user.id;
        token.globalRole = user.globalRole ?? GlobalRole.MEMBER;
        token.isGuest = user.isGuest ?? false;
      }
      return token;
    },
    session({ session, token }: { session: Session; token: JWT }) {
      session.user.id = token.id;
      session.user.globalRole = token.globalRole;
      session.user.isGuest = token.isGuest;
      return session;
    },
  },
} satisfies NextAuthConfig;
