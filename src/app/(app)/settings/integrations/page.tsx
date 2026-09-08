import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

import { IntegrationsSettings } from '@/components/settings/integrations-settings';
import { getActor } from '@/lib/api/actor';
import { pageMetadata } from '@/lib/seo';
import { listIntegrations } from '@/lib/services/integration.service';
import { listTeamsForActor } from '@/lib/services/team.service';

export const metadata: Metadata = pageMetadata({
  title: 'Integrations',
  description:
    'Connect an issue tracker to import stories and push agreed estimates back.',
  path: '/settings/integrations',
});

export default async function IntegrationsPage() {
  const actor = await getActor();
  if (!actor) redirect('/login');

  const [integrations, teams] = await Promise.all([
    listIntegrations(actor),
    listTeamsForActor(actor),
  ]);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Integrations</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Connect an issue tracker to import stories and push agreed estimates back.
        </p>
      </header>

      <IntegrationsSettings
        initialIntegrations={integrations}
        teams={teams.map((team) => ({ id: team.id, name: team.name }))}
      />
    </div>
  );
}
