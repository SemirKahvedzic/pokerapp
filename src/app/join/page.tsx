import type { Metadata } from 'next';
import { Spade } from 'lucide-react';
import Link from 'next/link';
import { Suspense } from 'react';

import { JoinByCodeForm } from '@/components/sessions/join-by-code-form';
import { Skeleton } from '@/components/ui/skeleton';
import { getActor } from '@/lib/api/actor';
import { publicEnv } from '@/lib/env';
import { pageMetadata } from '@/lib/seo';

export const metadata: Metadata = pageMetadata({
  title: 'Join a session',
  description:
    'Enter the session code your Scrum Master shared and join the Planning Poker room.',
  path: '/join',
  indexable: true,
});

export default async function JoinPage() {
  const actor = await getActor();

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="gutter-x py-6 [--gutter:1.5rem]">
        <Link
          href={actor && !actor.isGuest ? '/dashboard' : '/login'}
          className="inline-flex items-center gap-2 rounded font-semibold tracking-tight"
        >
          <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Spade className="size-4" />
          </span>
          Roarington Poker
        </Link>
      </header>

      <main className="gutter-b gutter-x flex flex-1 items-center justify-center [--gutter-b:4rem]">
        <div className="w-full max-w-sm space-y-6">
          <div className="space-y-1.5 text-center">
            <h1 className="text-2xl font-semibold tracking-tight">Join a session</h1>
            <p className="text-sm text-muted-foreground">
              Enter the code your Scrum Master shared.
            </p>
          </div>

          <Suspense fallback={<Skeleton className="h-64 w-full" />}>
            <JoinByCodeForm
              isSignedIn={Boolean(actor) && !actor?.isGuest}
              demoCode={publicEnv.demoMode ? 'DEM-234' : null}
            />
          </Suspense>
        </div>
      </main>
    </div>
  );
}
