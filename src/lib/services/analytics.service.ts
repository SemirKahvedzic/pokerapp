import { SessionStatus, StoryStatus } from '@/generated/prisma/enums';

import { ForbiddenError } from '../api/errors';
import { canViewAnalytics, type Actor } from '../auth/permissions';
import { prisma } from '../db';
import { compareCardValues } from '../estimation/scales';

/**
 * Reporting.
 *
 * Reads from `session_results` wherever possible - those rows were frozen
 * when each session ended, so a historical figure never changes because the
 * statistics code was improved afterwards. Only live sessions are computed
 * on the fly.
 */

/** Sessions the actor took part in or created; the basis of every figure. */
function visibilityFilter(actor: Actor) {
  return {
    OR: [{ createdById: actor.id }, { participants: { some: { userId: actor.id } } }],
  };
}

export interface DashboardStats {
  totalSessions: number;
  sessionsThisMonth: number;
  storiesEstimated: number;
  averageEstimate: number | null;
  averageDurationMs: number | null;
  consensusRate: number | null;
}

export async function getDashboardStats(actor: Actor): Promise<DashboardStats> {
  const startOfMonth = new Date();
  startOfMonth.setDate(1);
  startOfMonth.setHours(0, 0, 0, 0);

  const where = visibilityFilter(actor);

  const [totalSessions, sessionsThisMonth, storiesEstimated, results] = await Promise.all(
    [
      prisma.planningSession.count({ where }),
      prisma.planningSession.count({
        where: { AND: [where, { createdAt: { gte: startOfMonth } }] },
      }),
      prisma.story.count({
        where: { session: where, status: StoryStatus.ESTIMATED },
      }),
      prisma.sessionResult.findMany({
        where: { session: where },
        select: { durationMs: true, averageEstimate: true, consensusRate: true },
      }),
    ],
  );

  const withEstimates = results.filter((result) => result.averageEstimate !== null);

  return {
    totalSessions,
    sessionsThisMonth,
    storiesEstimated,
    averageEstimate:
      withEstimates.length > 0
        ? round2(
            withEstimates.reduce((sum, r) => sum + (r.averageEstimate ?? 0), 0) /
              withEstimates.length,
          )
        : null,
    averageDurationMs:
      results.length > 0
        ? Math.round(results.reduce((sum, r) => sum + r.durationMs, 0) / results.length)
        : null,
    consensusRate:
      results.length > 0
        ? round2(results.reduce((sum, r) => sum + r.consensusRate, 0) / results.length)
        : null,
  };
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export interface AnalyticsOverview {
  /** Estimate distribution across every finalised story. */
  estimateDistribution: Array<{ value: string; count: number }>;
  /** Average rounds needed per story - a proxy for how contentious sizing is. */
  averageRoundsPerStory: number | null;
  averageSecondsPerStory: number | null;
  consensusRate: number | null;
  storiesPerSession: number | null;
  /** Session-by-session trend, oldest first. */
  trend: Array<{
    sessionId: string;
    name: string;
    completedAt: string;
    averageEstimate: number | null;
    consensusRate: number;
    storiesEstimated: number;
    durationMinutes: number;
  }>;
}

export async function getAnalyticsOverview(
  actor: Actor,
  options: { teamId?: string | undefined } = {},
): Promise<AnalyticsOverview> {
  if (!canViewAnalytics(actor)) {
    throw new ForbiddenError('Guests cannot view analytics.');
  }

  const where = {
    AND: [
      visibilityFilter(actor),
      ...(options.teamId ? [{ teamId: options.teamId }] : []),
    ],
  };

  const [stories, results, roundAggregate] = await Promise.all([
    prisma.story.findMany({
      where: { session: where, status: StoryStatus.ESTIMATED },
      select: {
        finalEstimate: true,
        estimationDurationMs: true,
        _count: { select: { rounds: true } },
      },
    }),
    prisma.sessionResult.findMany({
      where: { session: where },
      select: {
        sessionId: true,
        averageEstimate: true,
        consensusRate: true,
        estimatedStories: true,
        durationMs: true,
        computedAt: true,
        session: { select: { name: true, completedAt: true } },
      },
      orderBy: { computedAt: 'asc' },
      take: 50,
    }),
    prisma.planningSession.count({
      where: { AND: [where, { status: SessionStatus.COMPLETED }] },
    }),
  ]);

  const counts = new Map<string, number>();
  for (const story of stories) {
    if (!story.finalEstimate) continue;
    counts.set(story.finalEstimate, (counts.get(story.finalEstimate) ?? 0) + 1);
  }

  const durations = stories
    .map((story) => story.estimationDurationMs)
    .filter((value): value is number => value !== null && value > 0);

  const totalRounds = stories.reduce((sum, story) => sum + story._count.rounds, 0);

  return {
    estimateDistribution: [...counts.entries()]
      .sort(([a], [b]) => compareCardValues(a, b))
      .map(([value, count]) => ({ value, count })),
    averageRoundsPerStory:
      stories.length > 0 ? round2(totalRounds / stories.length) : null,
    averageSecondsPerStory:
      durations.length > 0
        ? Math.round(durations.reduce((sum, ms) => sum + ms, 0) / durations.length / 1000)
        : null,
    consensusRate:
      results.length > 0
        ? round2(results.reduce((sum, r) => sum + r.consensusRate, 0) / results.length)
        : null,
    storiesPerSession:
      roundAggregate > 0 ? round2(stories.length / roundAggregate) : null,
    trend: results.map((result) => ({
      sessionId: result.sessionId,
      name: result.session.name,
      completedAt: (result.session.completedAt ?? result.computedAt).toISOString(),
      averageEstimate: result.averageEstimate,
      consensusRate: result.consensusRate,
      storiesEstimated: result.estimatedStories,
      durationMinutes: Math.round(result.durationMs / 60_000),
    })),
  };
}
