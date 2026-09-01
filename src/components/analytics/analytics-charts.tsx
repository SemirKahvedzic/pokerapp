'use client';

import { Table2 } from 'lucide-react';
import * as React from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatDate, formatPercent } from '@/lib/format';
import type { AnalyticsOverview } from '@/lib/services/analytics.service';

/**
 * Analytics charts.
 *
 * Both charts are single-series, so identity never rests on colour and no
 * legend is needed - the title names the series. Every chart is paired with a
 * table view, which is both the accessibility path and the relief required by
 * the palette's light-mode contrast warning.
 */

const AXIS_PROPS = {
  stroke: 'var(--color-chart-axis)',
  tick: { fill: 'var(--color-chart-ink)', fontSize: 12 },
  tickLine: false,
} as const;

function ChartTooltip({
  active,
  payload,
  label,
  unit,
}: {
  active?: boolean;
  payload?: Array<{ value?: number | string; name?: string }>;
  label?: string | number;
  unit?: string;
}) {
  if (!active || !payload?.length) return null;

  return (
    <div className="rounded-lg border border-border bg-popover px-3 py-2 text-sm shadow-overlay">
      <p className="font-medium">{label}</p>
      <p className="text-muted-foreground tabular">
        {payload[0]?.value}
        {unit ? ` ${unit}` : ''}
      </p>
    </div>
  );
}

/** Shared shell: a titled card with a chart / table toggle. */
function ChartCard({
  title,
  description,
  children,
  table,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
  table: React.ReactNode;
}) {
  const [showTable, setShowTable] = React.useState(false);

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle>{title}</CardTitle>
            <CardDescription className="mt-1">{description}</CardDescription>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setShowTable((value) => !value)}
            aria-pressed={showTable}
          >
            <Table2 />
            {showTable ? 'Chart' : 'Table'}
          </Button>
        </div>
      </CardHeader>
      <CardContent>{showTable ? table : children}</CardContent>
    </Card>
  );
}

export function EstimateDistributionChart({
  data,
}: {
  data: AnalyticsOverview['estimateDistribution'];
}) {
  if (data.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Estimate distribution</CardTitle>
        </CardHeader>
        <CardContent>
          <EmptyState
            title="Nothing estimated yet"
            description="Finish a session and the numbers your team reaches for will show up here."
          />
        </CardContent>
      </Card>
    );
  }

  const total = data.reduce((sum, entry) => sum + entry.count, 0);

  return (
    <ChartCard
      title="Estimate distribution"
      description="Which cards your team actually lands on."
      table={
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Estimate</TableHead>
              <TableHead className="text-right">Stories</TableHead>
              <TableHead className="text-right">Share</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.map((entry) => (
              <TableRow key={entry.value}>
                <TableCell className="font-medium tabular">{entry.value}</TableCell>
                <TableCell className="text-right tabular">{entry.count}</TableCell>
                <TableCell className="text-right tabular">
                  {formatPercent(entry.count / total)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      }
    >
      <ResponsiveContainer width="100%" height={260}>
        <BarChart data={data} margin={{ top: 16, right: 8, bottom: 4, left: -16 }}>
          <CartesianGrid
            vertical={false}
            stroke="var(--color-chart-grid)"
            strokeDasharray="3 3"
          />
          <XAxis dataKey="value" axisLine={false} {...AXIS_PROPS} />
          <YAxis allowDecimals={false} axisLine={false} {...AXIS_PROPS} />
          <Tooltip
            cursor={{ fill: 'var(--color-muted)' }}
            content={<ChartTooltip unit="stories" />}
          />
          <Bar
            dataKey="count"
            fill="var(--color-chart-1)"
            // Rounded data-end, square against the baseline.
            radius={[4, 4, 0, 0]}
            maxBarSize={48}
          />
        </BarChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}

export function EstimateTrendChart({ data }: { data: AnalyticsOverview['trend'] }) {
  if (data.length < 2) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Estimation trend</CardTitle>
        </CardHeader>
        <CardContent>
          <EmptyState
            title="Not enough history yet"
            description="Once you have finished a couple of sessions, the trend appears here."
          />
        </CardContent>
      </Card>
    );
  }

  const points = data.map((entry) => ({
    label: formatDate(entry.completedAt),
    name: entry.name,
    average: entry.averageEstimate,
    consensus: Math.round(entry.consensusRate * 100),
    stories: entry.storiesEstimated,
  }));

  return (
    <ChartCard
      title="Average estimate over time"
      description="How the size of the work your team takes on is changing."
      table={
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Session</TableHead>
              <TableHead>Finished</TableHead>
              <TableHead className="text-right">Avg estimate</TableHead>
              <TableHead className="text-right">Consensus</TableHead>
              <TableHead className="text-right">Stories</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {points.map((point) => (
              <TableRow key={`${point.name}-${point.label}`}>
                <TableCell className="font-medium">{point.name}</TableCell>
                <TableCell>{point.label}</TableCell>
                <TableCell className="text-right tabular">
                  {point.average ?? '–'}
                </TableCell>
                <TableCell className="text-right tabular">{point.consensus}%</TableCell>
                <TableCell className="text-right tabular">{point.stories}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      }
    >
      <ResponsiveContainer width="100%" height={260}>
        <LineChart data={points} margin={{ top: 16, right: 16, bottom: 4, left: -16 }}>
          <CartesianGrid
            vertical={false}
            stroke="var(--color-chart-grid)"
            strokeDasharray="3 3"
          />
          {/* Session dates are long labels. `minTickGap` drops the ones that
              would collide rather than overprinting them on a narrow phone. */}
          <XAxis dataKey="label" axisLine={false} minTickGap={28} {...AXIS_PROPS} />
          <YAxis allowDecimals axisLine={false} {...AXIS_PROPS} />
          <Tooltip content={<ChartTooltip unit="story points" />} />
          <Line
            type="monotone"
            dataKey="average"
            stroke="var(--color-chart-1)"
            strokeWidth={2}
            dot={{ r: 4, strokeWidth: 2, fill: 'var(--color-surface)' }}
            activeDot={{ r: 6 }}
            connectNulls
          />
        </LineChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}

export function ConsensusTrendChart({ data }: { data: AnalyticsOverview['trend'] }) {
  if (data.length < 2) return null;

  const points = data.map((entry) => ({
    label: formatDate(entry.completedAt),
    consensus: Math.round(entry.consensusRate * 100),
  }));

  return (
    <ChartCard
      title="Consensus rate over time"
      description="How often the team agrees first time. Rising is good."
      table={
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Finished</TableHead>
              <TableHead className="text-right">Consensus</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {points.map((point, index) => (
              <TableRow key={`${point.label}-${index}`}>
                <TableCell>{point.label}</TableCell>
                <TableCell className="text-right tabular">{point.consensus}%</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      }
    >
      <ResponsiveContainer width="100%" height={220}>
        <LineChart data={points} margin={{ top: 16, right: 16, bottom: 4, left: -16 }}>
          <CartesianGrid
            vertical={false}
            stroke="var(--color-chart-grid)"
            strokeDasharray="3 3"
          />
          <XAxis dataKey="label" axisLine={false} minTickGap={28} {...AXIS_PROPS} />
          <YAxis domain={[0, 100]} unit="%" axisLine={false} {...AXIS_PROPS} />
          <Tooltip content={<ChartTooltip unit="%" />} />
          <Line
            type="monotone"
            dataKey="consensus"
            stroke="var(--color-chart-3)"
            strokeWidth={2}
            dot={{ r: 4, strokeWidth: 2, fill: 'var(--color-surface)' }}
            activeDot={{ r: 6 }}
          />
        </LineChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}
