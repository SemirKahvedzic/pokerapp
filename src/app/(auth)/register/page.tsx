import type { Metadata } from 'next';
import { Suspense } from 'react';

import { AuthSwitchLink } from '@/components/auth/auth-switch-link';
import { RegisterForm } from '@/components/auth/register-form';
import { Skeleton } from '@/components/ui/skeleton';
import { pageMetadata } from '@/lib/seo';

export const metadata: Metadata = pageMetadata({
  title: 'Create an account',
  description:
    'Create an account and start running Planning Poker sessions with your team in minutes.',
  path: '/register',
  indexable: true,
});

export default function RegisterPage() {
  return (
    <div className="space-y-6">
      <div className="space-y-1.5 text-center">
        <h1 className="text-2xl font-semibold tracking-tight">Create your account</h1>
        <p className="text-sm text-muted-foreground">
          Start running planning sessions with your team.
        </p>
      </div>

      {/* useSearchParams needs a boundary so the shell can still be static. */}
      <Suspense fallback={<Skeleton className="h-72 w-full" />}>
        <RegisterForm />
      </Suspense>

      <p className="text-center text-sm text-muted-foreground">
        Already have an account?{' '}
        <Suspense fallback={null}>
          <AuthSwitchLink href="/login">Sign in</AuthSwitchLink>
        </Suspense>
      </p>
    </div>
  );
}
