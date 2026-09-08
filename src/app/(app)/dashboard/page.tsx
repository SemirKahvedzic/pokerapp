import {
  BarChart3,
  CheckCircle2,
  Clock,
  History,
  LogIn,
  Plus,
  Spade,
  Users,
} from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';

import { StatCard } from '@/components/dashboard/stat-card';
import { SessionList } from '@/components/sessions/session-list';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { getActor } from '@/lib/api/actor';
import { formatDurationMinutes, formatNumber, formatPercent } from '@/lib/format';
import { pageMetadata } from '@/lib/seo';
import { getDashboardStats } from '@/lib/services/analytics.service';
import { listSessionsForActor } from '@/lib/services/session.service';
import { listTeamsForActor } from '@/lib/services/team.service';

export const metadata: Metadata = pageMetadata({
  title: 'Dashboard',
  description:
    'Your planning at a glance - sessions you can open, what the team estimated recently and the quickest way into a room.',
  path: '/dashboard',
});

const QUICK_ACTIONS = [
  {
    href: '/sessions/new',
    label: 'New planning session',
    description: 'Set up a room and invite the team',
    icon: Plus,
    primary: true,
  },
  {
    href: '/join',
    label: 'Join a session',
    description: 'Enter a code you were given',
    icon: LogIn,
    primary: false,
  },
  {
    href: '/teams',
    label: 'My teams',
    description: 'Manage members and leads',
    icon: Users,
    primary: false,
  },
  {
    href: '/history',
    label: 'Session history',
    description: 'Review past estimates',
    icon: History,
    primary: false,
  },
] as const;

export default async function DashboardPage() {
  const actor = await getActor();
  if (!actor) redirect('/login');

  const [stats, sessions, teams] = await Promise.all([
    getDashboardStats(actor),
    listSessionsForActor(actor, { scope: 'mine', page: 1, pageSize: 5 }),
    listTeamsForActor(actor),
  ]);

  const activeSessions = sessions.items.filter(
    (session) => session.status === 'ACTIVE' || session.status === 'DRAFT',
  );

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {greeting()}, {actor.name.split(' ')[0]}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {activeSessions.length > 0
              ? `You have ${activeSessions.length} session${activeSessions.length === 1 ? '' : 's'} in progress.`
              : 'Nothing in progress. Start a session when the team is ready.'}
          </p>
        </div>

        <Button asChild>
          <Link href="/sessions/new">
            <Plus />
            New session
          </Link>
        </Button>
      </header>

      <section aria-label="Quick actions">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {QUICK_ACTIONS.map((action) => (
            <Link key={action.href} href={action.href} className="group">
              <Card className="h-full transition-colors hover:border-primary/40">
                <CardContent className="flex items-start gap-3 p-4">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary-subtle">
                    <action.icon
                      className="size-4 text-accent-foreground"
                      aria-hidden="true"
                    />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{action.label}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {action.description}
                    </p>
                  </div>
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      </section>

      <section aria-label="Statistics" className="space-y-3">
        <h2 className="text-sm font-semibold">Your numbers</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <StatCard
            label="Sessions"
            value={String(stats.totalSessions)}
            hint={`${stats.sessionsThisMonth} this month`}
            icon={Spade}
          />
          <StatCard
            label="Stories estimated"
            value={String(stats.storiesEstimated)}
            icon={CheckCircle2}
          />
          <StatCard
            label="Average estimate"
            value={formatNumber(stats.averageEstimate)}
            icon={BarChart3}
          />
          <StatCard
            label="Average duration"
            value={formatDurationMinutes(stats.averageDurationMs)}
            icon={Clock}
          />
          <StatCard
            label="Consensus rate"
            value={formatPercent(stats.consensusRate)}
            hint="First-round agreement"
            icon={Users}
          />
        </div>
      </section>

      <section aria-label="Recent sessions" className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">Recent sessions</h2>
          {sessions.items.length > 0 ? (
            <Button variant="ghost" size="sm" asChild>
              <Link href="/sessions">View all</Link>
            </Button>
          ) : null}
        </div>

        {sessions.items.length === 0 ? (
          <EmptyState
            icon={Spade}
            title="No sessions yet"
            description="Create your first planning session and invite your team."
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
      </section>

      {teams.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No teams yet"
          description="Create a team to start planning together and to see estimation trends."
          action={
            <Button asChild variant="outline">
              <Link href="/teams">Create a team</Link>
            </Button>
          }
        />
      ) : null}
    </div>
  );
}

function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}
