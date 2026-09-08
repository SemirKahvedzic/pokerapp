import { History } from 'lucide-react';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

import { HistoryFilters } from '@/components/sessions/history-filters';
import { SessionList } from '@/components/sessions/session-list';
import { EmptyState } from '@/components/ui/empty-state';
import { SessionStatus } from '@/generated/prisma/enums';
import { getActor } from '@/lib/api/actor';
import { pageMetadata } from '@/lib/seo';
import { listSessionsForActor } from '@/lib/services/session.service';
import { listTeamsForActor } from '@/lib/services/team.service';
import { listSessionsQuerySchema } from '@/lib/validation/session';

export const metadata: Metadata = pageMetadata({
  title: 'Session history',
  description: 'Every session you took part in, with the estimate the team agreed on.',
  path: '/history',
});

export default async function HistoryPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const actor = await getActor();
  if (!actor) redirect('/login');

  const raw = await searchParams;
  const parsed = listSessionsQuerySchema.safeParse(raw);
  const query = parsed.success ? parsed.data : listSessionsQuerySchema.parse({});

  const [sessions, teams] = await Promise.all([
    listSessionsForActor(actor, {
      ...query,
      // This page is always the caller's own history; listing every session
      // in the product is the admin screen's job.
      scope: 'mine',
      // History defaults to finished work; the filter can widen it.
      status: query.status ?? SessionStatus.COMPLETED,
      pageSize: 50,
    }),
    listTeamsForActor(actor),
  ]);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Session history</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Every session you took part in, with its results.
        </p>
      </header>

      <HistoryFilters teams={teams.map((team) => ({ id: team.id, name: team.name }))} />

      {sessions.items.length === 0 ? (
        <EmptyState
          icon={History}
          title="Nothing here yet"
          description="Finished sessions and their estimates will appear here."
        />
      ) : (
        <SessionList
          sessions={sessions.items}
          hrefFor={(session) => `/session/${session.code}/summary`}
        />
      )}
    </div>
  );
}
