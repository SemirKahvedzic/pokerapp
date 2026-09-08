import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';

import { AuthSwitchLink } from '@/components/auth/auth-switch-link';
import { LoginForm } from '@/components/auth/login-form';
import { Skeleton } from '@/components/ui/skeleton';
import { enabledOAuthProviders } from '@/lib/env';
import { pageMetadata } from '@/lib/seo';

export const metadata: Metadata = pageMetadata({
  title: 'Sign in',
  description:
    'Sign in to Roarington Poker to run and join Planning Poker sessions - hidden voting, live reveals and a record of every estimate.',
  path: '/login',
  indexable: true,
});

export default function LoginPage() {
  return (
    <div className="space-y-6">
      <div className="space-y-1.5 text-center">
        <h1 className="text-2xl font-semibold tracking-tight">Welcome back</h1>
        <p className="text-sm text-muted-foreground">
          Sign in to run and join planning sessions.
        </p>
      </div>

      {/* useSearchParams needs a boundary so the shell can still be static. */}
      <Suspense fallback={<Skeleton className="h-72 w-full" />}>
        <LoginForm oauthProviders={enabledOAuthProviders()} />
      </Suspense>

      <p className="text-center text-sm text-muted-foreground">
        Don&apos;t have an account?{' '}
        <Suspense fallback={null}>
          <AuthSwitchLink href="/register">Create one</AuthSwitchLink>
        </Suspense>
      </p>

      <p className="text-center text-sm text-muted-foreground">
        Joining a meeting?{' '}
        <Link href="/join" className="font-medium text-primary hover:underline">
          Enter a session code
        </Link>
      </p>
    </div>
  );
}
