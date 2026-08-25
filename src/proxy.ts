import NextAuth from 'next-auth';
import { NextResponse } from 'next/server';

import { authConfig, isPublicRoute } from '@/auth.config';

/**
 * Route protection.
 *
 * Next 16 renamed this convention from `middleware` to `proxy`; the contract
 * is unchanged.
 *
 * This is a redirect for unauthenticated visitors, NOT the security boundary.
 * Every API route and every service call authorizes independently, because
 * this layer only sees the URL and a decoded token - it cannot know whether
 * this particular person may read this particular session.
 *
 * It runs the edge-safe half of the Auth.js config (no adapter, no argon2).
 */
const { auth } = NextAuth(authConfig);

export default auth((request) => {
  const { pathname, search, origin } = request.nextUrl;

  if (isPublicRoute(pathname)) return NextResponse.next();
  if (request.auth) return NextResponse.next();

  const loginUrl = new URL('/login', origin);
  // Come back to where they were trying to go once they have signed in -
  // this is what makes a shared session link work for a signed-out colleague.
  loginUrl.searchParams.set('callbackUrl', `${pathname}${search}`);
  return NextResponse.redirect(loginUrl);
});

export const config = {
  matcher: [
    /*
     * Everything except Next internals, the auth endpoints themselves and
     * static files. `api/auth` must stay out or sign-in would redirect to
     * sign-in.
     */
    '/((?!api/auth|_next/static|_next/image|favicon.ico|icon.svg|robots.txt).*)',
  ],
};
