import NextAuth from 'next-auth';
import { NextResponse, type NextRequest } from 'next/server';

import { authConfig, isPublicRoute } from '@/auth.config';

/**
 * The origin the browser actually asked for.
 *
 * Neither `nextUrl.origin` nor `request.url` can be trusted here: inside this
 * layer both report the framework's internal origin (`localhost:3000`), so a
 * redirect built from either sends a deployed user to localhost. A relative
 * Location would sidestep the problem but Next rejects it.
 *
 * The forwarded headers are the truth, and are what Auth.js's own `trustHost`
 * relies on. Trusting `Host` for a redirect is safe here because the target is
 * always a path on the same host: an attacker forging the header only affects
 * the response to their own request.
 */
function requestOrigin(request: NextRequest): string {
  const forwardedHost = request.headers.get('x-forwarded-host');
  // Can be a comma-separated chain when several proxies are involved.
  const host = (forwardedHost ?? request.headers.get('host'))?.split(',')[0]?.trim();

  if (!host) return request.nextUrl.origin;

  const protocol =
    request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim() ??
    request.nextUrl.protocol.replace(':', '');

  return `${protocol}://${host}`;
}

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
  const { pathname, search } = request.nextUrl;

  if (isPublicRoute(pathname)) return NextResponse.next();
  if (request.auth) return NextResponse.next();

  const loginUrl = new URL('/login', requestOrigin(request));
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
