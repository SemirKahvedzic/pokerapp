'use client';

import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  FileText,
  SkipForward,
} from 'lucide-react';
import Link from 'next/link';
import * as React from 'react';

import { StatCard } from '@/components/dashboard/stat-card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { toast } from '@/components/ui/toaster';
import {
  formatDate,
  formatDurationMinutes,
  formatNumber,
  formatPercent,
} from '@/lib/format';
import type { SessionSummaryDto } from '@/lib/session/dto';

/**
 * What the team sees when the session ends.
 *
 * Exports are plain links rather than fetch-and-blob: the browser handles the
 * download natively, and the endpoint sets the filename.
 */
export function SessionSummaryView({ summary }: { summary: SessionSummaryDto }) {
  const copySummary = async () => {
    const lines = [
      `${summary.session.name}`,
      `${summary.estimatedStories} of ${summary.totalStories} stories estimated`,
      `Duration: ${formatDurationMinutes(summary.durationMs)}`,
      `Average estimate: ${summary.averageEstimate ?? 'n/a'}`,
      `Consensus rate: ${formatPercent(summary.consensusRate)}`,
      '',
      ...summary.stories.map(
        (story) =>
          `${story.externalKey ? `${story.externalKey} ` : ''}${story.title} — ${
            story.finalEstimate ??
            (story.status === 'SKIPPED' ? 'skipped' : 'not estimated')
          }`,
      ),
    ];

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      toast.success('Summary copied to your clipboard');
    } catch {
      toast.error('Your browser would not let us copy. Try the CSV export instead.');
    }
  };

  return (
    <div className="gutter-b gutter-x mx-auto max-w-5xl space-y-6 pt-8 [--gutter-b:2rem] sm:[--gutter:1.5rem]">
      <Button variant="ghost" size="sm" asChild className="-ml-2">
        <Link href="/history">
          <ArrowLeft />
          Back to history
        </Link>
      </Button>

      <header className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline" className="font-mono">
            {summary.session.code}
          </Badge>
          {summary.session.team ? (
            <span className="text-sm text-muted-foreground">
              {summary.session.team.name}
            </span>
          ) : null}
          {summary.session.completedAt ? (
            <span className="text-sm text-muted-foreground">
              · {formatDate(summary.session.completedAt)}
            </span>
          ) : null}
        </div>

        <h1 className="text-2xl font-semibold tracking-tight">
          {summary.session.status === 'COMPLETED'
            ? 'Planning session complete'
            : summary.session.name}
        </h1>
        <p className="text-sm text-muted-foreground">
          {summary.session.name} · hosted by {summary.session.createdBy.name} ·{' '}
          {summary.participantCount} participants
        </p>
      </header>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <StatCard
          label="Stories"
          value={String(summary.totalStories)}
          hint={`${summary.totalRounds} voting rounds`}
        />
        <StatCard
          label="Estimated"
          value={String(summary.estimatedStories)}
          icon={CheckCircle2}
        />
        <StatCard
          label="Skipped"
          value={String(summary.skippedStories)}
          icon={SkipForward}
        />
        <StatCard
          label="Duration"
          value={formatDurationMinutes(summary.durationMs)}
          icon={Clock}
        />
        <StatCard
          label="Consensus"
          value={formatPercent(summary.consensusRate)}
          hint={`Of ${summary.estimatedStories} estimated · avg ${formatNumber(
            summary.averageEstimate,
          )}`}
        />
      </div>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <CardTitle>Results</CardTitle>
            <div className="flex w-full flex-wrap gap-2 sm:w-auto">
              <Button variant="outline" size="sm" onClick={() => void copySummary()}>
                <Copy />
                Copy summary
              </Button>
              <Button variant="outline" size="sm" asChild>
                <a
                  href={`/api/sessions/${summary.session.id}/export?format=csv`}
                  download
                >
                  <Download />
                  CSV
                </a>
              </Button>
              <Button variant="outline" size="sm" asChild>
                <a
                  href={`/api/sessions/${summary.session.id}/export?format=pdf`}
                  download
                >
                  <FileText />
                  PDF
                </a>
              </Button>
            </div>
          </div>
        </CardHeader>

        <CardContent>
          <Table className="min-w-[48rem]">
            <TableHeader>
              <TableRow>
                <TableHead>Story</TableHead>
                <TableHead className="text-right">Final estimate</TableHead>
                <TableHead>Votes</TableHead>
                <TableHead>Consensus</TableHead>
                <TableHead className="text-right">Duration</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {summary.stories.map((story) => (
                <TableRow key={story.id}>
                  <TableCell>
                    <span className="flex flex-col">
                      <span className="flex items-center gap-2">
                        {story.externalKey ? (
                          <span className="font-mono text-xs text-muted-foreground">
                            {story.externalKey}
                          </span>
                        ) : null}
                        <span className="font-medium">{story.title}</span>
                      </span>
                      {story.rounds > 1 ? (
                        <span className="text-xs text-muted-foreground">
                          {story.rounds} rounds
                        </span>
                      ) : null}
                    </span>
                  </TableCell>
                  <TableCell className="text-right">
                    {story.finalEstimate ? (
                      <span className="inline-flex items-center justify-end gap-1.5">
                        <span className="font-semibold tabular">
                          {story.finalEstimate}
                        </span>
                        {story.autoEstimated ? (
                          <Badge
                            variant="muted"
                            title="No estimate was set, so closing the session recorded the card the votes pointed at."
                          >
                            auto
                          </Badge>
                        ) : null}
                      </span>
                    ) : (
                      <Badge variant="muted">
                        {story.status === 'SKIPPED' ? 'Skipped' : 'Not estimated'}
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell>
                    <span className="flex flex-wrap gap-1">
                      {story.votes.length === 0 ? (
                        <span className="text-xs text-muted-foreground">–</span>
                      ) : (
                        story.votes.map((vote, index) => (
                          <span
                            key={`${story.id}-${index}`}
                            className="inline-flex size-6 items-center justify-center rounded bg-muted text-xs font-medium tabular"
                          >
                            {vote}
                          </span>
                        ))
                      )}
                    </span>
                  </TableCell>
                  <TableCell>
                    {story.consensus ? (
                      <Badge variant="success">Yes</Badge>
                    ) : story.votes.length > 0 ? (
                      <Badge variant="muted">No</Badge>
                    ) : (
                      <span className="text-xs text-muted-foreground">–</span>
                    )}
                  </TableCell>
                  <TableCell className="text-right text-sm text-muted-foreground tabular">
                    {formatDurationMinutes(story.durationMs)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <div className="flex justify-center">
        <Button asChild>
          <Link href="/dashboard">Return to dashboard</Link>
        </Button>
      </div>
    </div>
  );
}
