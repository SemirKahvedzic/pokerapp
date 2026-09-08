import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

import { CreateSessionForm } from '@/components/sessions/create-session-form';
import { getActor } from '@/lib/api/actor';
import { pageMetadata } from '@/lib/seo';
import { listTeamsForActor } from '@/lib/services/team.service';

export const metadata: Metadata = pageMetadata({
  title: 'New planning session',
  description:
    'Set up a Planning Poker room: name it, choose the deck everyone votes with and pick a timer.',
  path: '/sessions/new',
});

export default async function NewSessionPage() {
  const actor = await getActor();
  if (!actor) redirect('/login');

  const teams = await listTeamsForActor(actor);

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">
          Create a planning session
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          You can change any of this later, and add stories once the room is open.
        </p>
      </header>

      <CreateSessionForm
        teams={teams.map((team) => ({ id: team.id, name: team.name }))}
      />
    </div>
  );
}
