'use client';

import { Sparkles, TrendingUp } from 'lucide-react';
import * as React from 'react';

import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import type { RoundStatistics } from '@/lib/estimation/stats';
import type { SessionSnapshotDto } from '@/lib/session/dto';
import { cn } from '@/lib/utils';

/**
 * The numbers, shown once the cards are face-up.
 *
 * Averages are suppressed for non-numeric decks rather than being faked -
 * "the average t-shirt size is 2.5" is worse than no number at all.
 */

function Statistic({
  label,
  value,
  emphasis = false,
}: {
  label: string;
  value: string;
  emphasis?: boolean;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-xs tracking-wide text-muted-foreground uppercase">{label}</dt>
      <dd
        className={cn(
          'mt-0.5 truncate tabular',
          emphasis ? 'text-2xl font-semibold' : 'text-lg font-medium',
        )}
      >
        {value}
      </dd>
    </div>
  );
}

export interface RevealPanelProps {
  statistics: RoundStatistics;
  suggestedEstimate: string | null;
  snapshot: SessionSnapshotDto;
}

export function RevealPanel({
  statistics,
  suggestedEstimate,
  snapshot,
}: RevealPanelProps) {
  const hasNumbers = statistics.numericVoteCount > 0;
  const distribution = Object.entries(statistics.distribution);
  const maxCount = Math.max(...distribution.map(([, count]) => count), 1);

  return (
    <section
      aria-label="Round results"
      className="animate-fade-in-up space-y-4 rounded-xl border border-border bg-surface p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <TrendingUp className="size-4 text-muted-foreground" aria-hidden="true" />
          Results
        </h3>

        {statistics.consensus ? (
          <Badge variant="success" className="gap-1">
            <Sparkles className="size-3" />
            Consensus reached
          </Badge>
        ) : (
          <Badge variant="warning">No consensus</Badge>
        )}
      </div>

      <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {hasNumbers ? (
          <>
            <Statistic label="Average" value={String(statistics.average)} emphasis />
            <Statistic label="Median" value={String(statistics.median)} emphasis />
            <Statistic label="Lowest" value={String(statistics.min)} />
            <Statistic label="Highest" value={String(statistics.max)} />
          </>
        ) : (
          <>
            <Statistic label="Votes" value={String(statistics.totalVotes)} emphasis />
            <Statistic
              label="Most common"
              value={statistics.mode.join(', ') || '–'}
              emphasis
            />
          </>
        )}
      </dl>

      {!hasNumbers && statistics.totalVotes > 0 ? (
        <p className="text-xs text-muted-foreground">
          This deck has no numeric values, so there is no average to report.
        </p>
      ) : null}

      <Separator />

      <div className="space-y-2">
        <p className="text-xs tracking-wide text-muted-foreground uppercase">
          Distribution
        </p>
        <ul className="space-y-1.5">
          {distribution.map(([value, count]) => (
            <li key={value} className="flex items-center gap-3">
              <span className="w-8 shrink-0 text-sm font-medium tabular">{value}</span>
              <div className="h-5 flex-1 overflow-hidden rounded bg-muted">
                <div
                  className={cn(
                    'h-full rounded transition-[width] duration-500',
                    suggestedEstimate === value ? 'bg-primary' : 'bg-chart-2',
                  )}
                  style={{ width: `${(count / maxCount) * 100}%` }}
                />
              </div>
              <span className="w-10 shrink-0 text-right text-xs text-muted-foreground tabular">
                {count} {count === 1 ? 'vote' : 'votes'}
              </span>
            </li>
          ))}
        </ul>
      </div>

      {!snapshot.settings.anonymousVoting && snapshot.currentRound?.votes ? (
        <>
          <Separator />
          <ul className="grid grid-cols-2 gap-x-4 gap-y-1.5 sm:grid-cols-3">
            {snapshot.currentRound.votes.map((vote) => (
              <li
                key={vote.user?.id ?? vote.value}
                className="flex items-center justify-between gap-2 text-sm"
              >
                <span className="truncate text-muted-foreground">
                  {vote.user?.name ?? 'Anonymous'}
                </span>
                <span className="font-semibold tabular">{vote.value}</span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}
