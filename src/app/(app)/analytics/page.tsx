import { BarChart3, Clock, Repeat, Users } from 'lucide-react';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

import {
  ConsensusTrendChart,
  EstimateDistributionChart,
  EstimateTrendChart,
} from '@/components/analytics/analytics-charts';
import { StatCard } from '@/components/dashboard/stat-card';
import { getActor } from '@/lib/api/actor';
import { formatNumber, formatPercent } from '@/lib/format';
import { pageMetadata } from '@/lib/seo';
import { getAnalyticsOverview } from '@/lib/services/analytics.service';

export const metadata: Metadata = pageMetadata({
  title: 'Analytics',
  description:
    'Estimation patterns across the sessions you took part in - estimate distribution, averages over time and consensus rate.',
  path: '/analytics',
});

export default async function AnalyticsPage() {
  const actor = await getActor();
  if (!actor) redirect('/login');

  const overview = await getAnalyticsOverview(actor);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Analytics</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Estimation patterns across the sessions you took part in.
        </p>
      </header>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Rounds per story"
          value={formatNumber(overview.averageRoundsPerStory)}
          hint="Lower means quicker agreement"
          icon={Repeat}
        />
        <StatCard
          label="Time per story"
          value={
            overview.averageSecondsPerStory === null
              ? '–'
              : `${Math.round(overview.averageSecondsPerStory / 60)} min`
          }
          icon={Clock}
        />
        <StatCard
          label="Consensus rate"
          value={formatPercent(overview.consensusRate)}
          icon={Users}
        />
        <StatCard
          label="Stories per session"
          value={formatNumber(overview.storiesPerSession)}
          icon={BarChart3}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <EstimateDistributionChart data={overview.estimateDistribution} />
        <EstimateTrendChart data={overview.trend} />
      </div>

      <ConsensusTrendChart data={overview.trend} />
    </div>
  );
}
