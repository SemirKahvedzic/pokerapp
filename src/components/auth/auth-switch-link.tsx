'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import type { ReactNode } from 'react';

/**
 * The "Sign in" / "Create one" link between the two auth pages, carrying
 * whatever `callbackUrl` brought the visitor here - a team invite, most often.
 * Losing it means someone who followed an invite, then decided they already
 * had an account, lands on the dashboard wondering what happened to the team.
 *
 * A client component rather than a `searchParams` read in the page, because
 * reading them on the server would make both auth pages render per request.
 */
export function AuthSwitchLink({
  href,
  children,
}: {
  href: '/login' | '/register';
  children: ReactNode;
}) {
  const callbackUrl = useSearchParams().get('callbackUrl');
  const target = callbackUrl
    ? `${href}?callbackUrl=${encodeURIComponent(callbackUrl)}`
    : href;

  return (
    <Link href={target} className="font-medium text-primary hover:underline">
      {children}
    </Link>
  );
}
