import { Plus, Spade } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';

import { SessionList } from '@/components/sessions/session-list';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { getActor } from '@/lib/api/actor';
import { pageMetadata } from '@/lib/seo';
import { listSessionsForActor } from '@/lib/services/session.service';
import { listSessionsQuerySchema } from '@/lib/validation/session';

export const metadata: Metadata = pageMetadata({
  title: 'Planning sessions',
  description:
    'Every Planning Poker session you can access, with its status, team and join code.',
  path: '/sessions',
});

export default async function SessionsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const actor = await getActor();
  if (!actor) redirect('/login');

  const raw = await searchParams;
  // Query strings are user input like any other; fall back to defaults rather
  // than throwing on a hand-edited URL.
  const parsed = listSessionsQuerySchema.safeParse(raw);
  const query = parsed.success ? parsed.data : listSessionsQuerySchema.parse({});

  // Always the caller's own sessions; listing every session in the product is
  // the admin screen's job, not something a hand-edited URL opts into.
  const sessions = await listSessionsForActor(actor, { ...query, scope: 'mine' });

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Planning sessions</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {sessions.total} session{sessions.total === 1 ? '' : 's'} you can access.
          </p>
        </div>
        <Button asChild>
          <Link href="/sessions/new">
            <Plus />
            New session
          </Link>
        </Button>
      </header>

      {sessions.items.length === 0 ? (
        <EmptyState
          icon={Spade}
          title="No sessions yet"
          description="Create your first planning session."
          action={
            <Button asChild>
              <Link href="/sessions/new">
                <Plus />
                New planning session
              </Link>
            </Button>
          }
        />
      ) : (
        <SessionList sessions={sessions.items} />
      )}
    </div>
  );
}
