import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

import { TeamsView } from '@/components/teams/teams-view';
import { getActor } from '@/lib/api/actor';
import { pageMetadata } from '@/lib/seo';
import { listTeamsForActor } from '@/lib/services/team.service';

export const metadata: Metadata = pageMetadata({
  title: 'Teams',
  description:
    'Create teams, manage members and leads, and invite people who have no account yet.',
  path: '/teams',
});

export default async function TeamsPage() {
  const actor = await getActor();
  if (!actor) redirect('/login');

  const teams = await listTeamsForActor(actor);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Teams</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Teams own planning sessions and give the analytics something to compare.
        </p>
      </header>

      <TeamsView initialTeams={teams} currentUserId={actor.id} />
    </div>
  );
}
