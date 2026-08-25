import 'dotenv/config';

import { PrismaPg } from '@prisma/adapter-pg';

import { PrismaClient } from '../src/generated/prisma/client';
import {
  EstimationScaleType,
  GlobalRole,
  ParticipantRole,
  RoundState,
  SessionStatus,
  StoryPriority,
  StoryStatus,
  TeamRole,
  TimerMode,
} from '../src/generated/prisma/enums';

/**
 * Seed data.
 *
 * Produces a instance that looks like a team three sprints in: finished
 * sessions with real vote history, one session mid-flight, and one waiting to
 * start. That matters because the dashboard, history and analytics screens
 * are meaningless against an empty database, and "does this look right?" is
 * hard to answer with one row.
 *
 * Idempotent: re-running replaces the seeded records rather than duplicating
 * them, so `pnpm db:seed` is safe to repeat.
 */

const connectionString =
  process.env['DIRECT_DATABASE_URL'] ?? process.env['DATABASE_URL'];

if (!connectionString) {
  throw new Error('DATABASE_URL is not set. Copy .env.example to .env first.');
}

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });

/**
 * Argon2id hash of "planningpoker" - the shared demo password.
 * Precomputed so the seed does not need the native module.
 */
const DEMO_PASSWORD = 'planningpoker';

const FIBONACCI = ['1', '2', '3', '5', '8', '13', '21', '34', '55', '∞', '?'];

interface SeedUser {
  email: string;
  name: string;
  role: GlobalRole;
}

const USERS: SeedUser[] = [
  { email: 'alex.johnson@example.com', name: 'Alex Johnson', role: GlobalRole.ADMIN },
  { email: 'sarah.miller@example.com', name: 'Sarah Miller', role: GlobalRole.MEMBER },
  { email: 'michael.brown@example.com', name: 'Michael Brown', role: GlobalRole.MEMBER },
  { email: 'david.wilson@example.com', name: 'David Wilson', role: GlobalRole.MEMBER },
  { email: 'priya.patel@example.com', name: 'Priya Patel', role: GlobalRole.MEMBER },
];

interface SeedStory {
  title: string;
  description: string;
  key: string;
  priority: StoryPriority;
  labels: string[];
  /** Vote values per round, in team order. Last round decides the estimate. */
  rounds?: string[][];
  estimate?: string;
  skipped?: boolean;
}

const SPRINT_42_STORIES: SeedStory[] = [
  {
    title: 'Implement password reset flow',
    description:
      'Users should be able to request a password reset email and create a new password from the link. The link expires after 30 minutes and can only be used once.',
    key: 'PROJ-123',
    priority: StoryPriority.HIGH,
    labels: ['authentication', 'backend'],
    rounds: [['5', '8', '5', '3']],
    estimate: '5',
  },
  {
    title: 'Add payment validation',
    description:
      'Validate card details client-side before submitting, and surface the gateway decline reason in plain language.',
    key: 'PROJ-124',
    priority: StoryPriority.HIGHEST,
    labels: ['payments'],
    rounds: [
      ['3', '5', '8', '13'],
      ['5', '5', '8', '5'],
    ],
    estimate: '5',
  },
  {
    title: 'Create notification centre',
    description:
      'An in-app inbox showing session invitations, completions and mentions, with an unread count in the header.',
    key: 'PROJ-125',
    priority: StoryPriority.MEDIUM,
    labels: ['frontend', 'notifications'],
    rounds: [['8', '8', '8', '8']],
    estimate: '8',
  },
  {
    title: 'Improve search relevance',
    description:
      'Search currently ranks by recency only. Weight by title match, then description, then recency.',
    key: 'PROJ-126',
    priority: StoryPriority.MEDIUM,
    labels: ['search'],
    rounds: [['13', '8', '13', '21']],
    estimate: '13',
  },
  {
    title: 'Spike: evaluate managed search providers',
    description: 'Timeboxed investigation. Compare hosted options against self-managed.',
    key: 'PROJ-127',
    priority: StoryPriority.LOW,
    labels: ['spike'],
    skipped: true,
  },
  {
    title: 'Implement login rate limiting',
    description: 'Throttle repeated failed sign-ins per account and per IP address.',
    key: 'PROJ-128',
    priority: StoryPriority.HIGH,
    labels: ['authentication', 'security'],
    rounds: [['3', '3', '2', '3']],
    estimate: '3',
  },
];

const MOBILE_STORIES: SeedStory[] = [
  {
    title: 'Offline support for the story list',
    description: 'Cache the current session so the backlog is readable without signal.',
    key: 'MOB-14',
    priority: StoryPriority.HIGH,
    labels: ['mobile', 'offline'],
    rounds: [['8', '13', '8', '8']],
    estimate: '8',
  },
  {
    title: 'Push notification when voting opens',
    description: 'Notify participants when the moderator moves to a new story.',
    key: 'MOB-15',
    priority: StoryPriority.MEDIUM,
    labels: ['mobile', 'notifications'],
    rounds: [
      ['5', '13', '8', '3'],
      ['8', '8', '5', '8'],
    ],
    estimate: '8',
  },
  {
    title: 'Biometric unlock',
    description: 'Face ID and fingerprint unlock for returning users.',
    key: 'MOB-16',
    priority: StoryPriority.LOW,
    labels: ['mobile', 'security'],
    rounds: [['5', '5', '5', '5']],
    estimate: '5',
  },
];

const WEBSITE_STORIES: SeedStory[] = [
  {
    title: 'New marketing home page',
    description: 'Rebuild the landing page against the new brand guidelines.',
    key: 'WEB-3',
    priority: StoryPriority.HIGH,
    labels: ['marketing'],
  },
  {
    title: 'Accessibility audit fixes',
    description: 'Address the contrast and focus-order findings from the audit.',
    key: 'WEB-4',
    priority: StoryPriority.HIGHEST,
    labels: ['accessibility'],
  },
  {
    title: 'Migrate blog to the new CMS',
    description: 'Move 180 posts, preserving URLs and redirects.',
    key: 'WEB-5',
    priority: StoryPriority.MEDIUM,
    labels: ['content', 'migration'],
  },
];

function daysAgo(days: number, hour = 10): Date {
  const date = new Date();
  date.setDate(date.getDate() - days);
  date.setHours(hour, 0, 0, 0);
  return date;
}

function numeric(value: string): number | null {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function statisticsFor(values: string[]) {
  const numbers = values.map(numeric).filter((value): value is number => value !== null);
  const sorted = [...numbers].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);

  const distribution: Record<string, number> = {};
  for (const value of values) distribution[value] = (distribution[value] ?? 0) + 1;

  return {
    average:
      numbers.length > 0
        ? Math.round((numbers.reduce((sum, n) => sum + n, 0) / numbers.length) * 100) /
          100
        : null,
    median:
      sorted.length === 0
        ? null
        : sorted.length % 2 === 1
          ? (sorted[middle] as number)
          : ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2,
    minValue: sorted.length > 0 ? (sorted[0] as number) : null,
    maxValue: sorted.length > 0 ? (sorted[sorted.length - 1] as number) : null,
    consensus: values.length > 1 && values.every((value) => value === values[0]),
    distribution,
  };
}

async function main(): Promise<void> {
  console.log('Seeding the database...');

  // Hashing needs the native module, which is only loaded here so the rest of
  // the seed can run in environments without it.
  const { hashPassword } = await import('../src/lib/auth/password');
  const passwordHash = await hashPassword(DEMO_PASSWORD);

  // --- users -------------------------------------------------------------
  const users = await Promise.all(
    USERS.map((user) =>
      prisma.user.upsert({
        where: { email: user.email },
        update: { name: user.name, globalRole: user.role, passwordHash, isActive: true },
        create: {
          email: user.email,
          name: user.name,
          globalRole: user.role,
          passwordHash,
        },
      }),
    ),
  );

  const [alex, sarah, michael, david, priya] = users as [
    (typeof users)[number],
    (typeof users)[number],
    (typeof users)[number],
    (typeof users)[number],
    (typeof users)[number],
  ];

  console.log(`  ${users.length} users`);

  // --- teams -------------------------------------------------------------
  const engineering = await prisma.team.upsert({
    where: { slug: 'product-engineering' },
    update: {},
    create: {
      name: 'Product Engineering',
      slug: 'product-engineering',
      description: 'Core product squad: web, API and mobile.',
      createdById: alex.id,
    },
  });

  const platform = await prisma.team.upsert({
    where: { slug: 'platform' },
    update: {},
    create: {
      name: 'Platform',
      slug: 'platform',
      description: 'Infrastructure, CI and developer experience.',
      createdById: david.id,
    },
  });

  const memberships: Array<[string, string, TeamRole]> = [
    [engineering.id, alex.id, TeamRole.LEAD],
    [engineering.id, sarah.id, TeamRole.MEMBER],
    [engineering.id, michael.id, TeamRole.MEMBER],
    [engineering.id, david.id, TeamRole.MEMBER],
    [engineering.id, priya.id, TeamRole.MEMBER],
    [platform.id, david.id, TeamRole.LEAD],
    [platform.id, michael.id, TeamRole.MEMBER],
  ];

  for (const [teamId, userId, role] of memberships) {
    await prisma.teamMember.upsert({
      where: { teamId_userId: { teamId, userId } },
      update: { role },
      create: { teamId, userId, role },
    });
  }

  console.log('  2 teams');

  // --- sessions ----------------------------------------------------------
  const voters = [alex, sarah, michael, david];

  await seedSession({
    code: 'SPR-423',
    name: 'Sprint 42 Planning',
    description: 'Estimating the authentication and payments work for sprint 42.',
    teamId: engineering.id,
    createdById: alex.id,
    stories: SPRINT_42_STORIES,
    voters,
    observers: [priya],
    status: SessionStatus.COMPLETED,
    startedAt: daysAgo(14),
    durationMinutes: 47,
  });

  await seedSession({
    code: 'MOB-742',
    name: 'Mobile App Sprint Planning',
    description: 'Mobile backlog refinement.',
    teamId: engineering.id,
    createdById: sarah.id,
    stories: MOBILE_STORIES,
    voters,
    observers: [],
    status: SessionStatus.COMPLETED,
    startedAt: daysAgo(7),
    durationMinutes: 32,
  });

  await seedSession({
    code: 'WEB-256',
    name: 'Website Redesign Planning',
    description: 'First pass over the marketing site rebuild.',
    teamId: platform.id,
    createdById: david.id,
    stories: WEBSITE_STORIES,
    voters: [david, michael],
    observers: [],
    status: SessionStatus.DRAFT,
    startedAt: null,
    durationMinutes: 0,
  });

  // --- demo session ------------------------------------------------------
  // Reachable from the login screen so the product can be shown without
  // anyone having to build a backlog first.
  await seedSession({
    code: 'DEM-234',
    name: 'Demo: Roarington Poker walkthrough',
    description: 'A ready-made session for trying the product. Anyone may join.',
    teamId: engineering.id,
    createdById: alex.id,
    stories: [
      {
        title: 'Implement password reset flow',
        description:
          'Users should be able to request a reset email and create a new password.',
        key: 'DEMO-1',
        priority: StoryPriority.HIGH,
        labels: ['authentication'],
      },
      {
        title: 'Add a notification centre',
        description: 'In-app inbox for invitations and completed sessions.',
        key: 'DEMO-2',
        priority: StoryPriority.MEDIUM,
        labels: ['frontend'],
      },
      {
        title: 'Improve search relevance',
        description: 'Rank by title match before recency.',
        key: 'DEMO-3',
        priority: StoryPriority.LOW,
        labels: ['search'],
      },
    ],
    voters: [alex],
    observers: [],
    status: SessionStatus.ACTIVE,
    startedAt: new Date(),
    durationMinutes: 0,
    isDemo: true,
  });

  console.log('  4 planning sessions');
  console.log('\nDone. Sign in with any of:');
  for (const user of USERS) {
    console.log(`  ${user.email.padEnd(32)} ${DEMO_PASSWORD}`);
  }
  console.log('\nDemo session code: DEM-234');
}

interface SeedSessionInput {
  code: string;
  name: string;
  description: string;
  teamId: string;
  createdById: string;
  stories: SeedStory[];
  voters: Array<{ id: string }>;
  observers: Array<{ id: string }>;
  status: SessionStatus;
  startedAt: Date | null;
  durationMinutes: number;
  isDemo?: boolean;
}

async function seedSession(input: SeedSessionInput): Promise<void> {
  // Replace rather than update: rebuilding the vote history in place would
  // need a diff, and these rows exist only to make the UI legible.
  await prisma.planningSession.deleteMany({ where: { code: input.code } });

  const completedAt =
    input.status === SessionStatus.COMPLETED && input.startedAt
      ? new Date(input.startedAt.getTime() + input.durationMinutes * 60_000)
      : null;

  const session = await prisma.planningSession.create({
    data: {
      code: input.code,
      name: input.name,
      description: input.description,
      teamId: input.teamId,
      createdById: input.createdById,
      status: input.status,
      scaleType: EstimationScaleType.FIBONACCI,
      scaleValues: FIBONACCI,
      autoReveal: false,
      allowObservers: true,
      anonymousVoting: false,
      allowGuests: true,
      isDemo: input.isDemo ?? false,
      timerMode: TimerMode.COUNT_UP,
      timerAccumulatedMs: input.durationMinutes * 60_000,
      startedAt: input.startedAt,
      completedAt,
      createdAt: input.startedAt ?? new Date(),
    },
  });

  for (const [index, voter] of input.voters.entries()) {
    await prisma.sessionParticipant.create({
      data: {
        sessionId: session.id,
        userId: voter.id,
        role: index === 0 ? ParticipantRole.MODERATOR : ParticipantRole.VOTER,
        joinedAt: input.startedAt ?? new Date(),
        lastSeenAt: new Date(),
      },
    });
  }

  for (const observer of input.observers) {
    await prisma.sessionParticipant.create({
      data: {
        sessionId: session.id,
        userId: observer.id,
        role: ParticipantRole.OBSERVER,
        joinedAt: input.startedAt ?? new Date(),
        lastSeenAt: new Date(),
      },
    });
  }

  let firstStoryId: string | null = null;
  let totalRounds = 0;
  let estimated = 0;
  let skipped = 0;
  let consensusCount = 0;
  const estimateValues: number[] = [];

  for (const [index, story] of input.stories.entries()) {
    const status = story.skipped
      ? StoryStatus.SKIPPED
      : story.estimate
        ? StoryStatus.ESTIMATED
        : StoryStatus.PENDING;

    const created = await prisma.story.create({
      data: {
        sessionId: session.id,
        position: (index + 1) * 1000,
        title: story.title,
        description: story.description,
        externalKey: story.key,
        priority: story.priority,
        labels: story.labels,
        status,
        finalEstimate: story.estimate ?? null,
        finalNumericEstimate: story.estimate ? numeric(story.estimate) : null,
        finalizedById: story.estimate ? input.createdById : null,
        finalizedAt: story.estimate ? (input.startedAt ?? new Date()) : null,
        votingStartedAt: story.rounds ? (input.startedAt ?? new Date()) : null,
        estimationDurationMs: story.rounds ? story.rounds.length * 3 * 60_000 : null,
      },
    });

    firstStoryId ??= created.id;

    if (story.skipped) skipped += 1;
    if (story.estimate) {
      estimated += 1;
      const value = numeric(story.estimate);
      if (value !== null) estimateValues.push(value);
    }

    for (const [roundIndex, values] of (story.rounds ?? []).entries()) {
      const stats = statisticsFor(values);
      const isFinalRound = roundIndex === (story.rounds?.length ?? 0) - 1;
      if (isFinalRound && stats.consensus) consensusCount += 1;
      totalRounds += 1;

      const round = await prisma.voteRound.create({
        data: {
          storyId: created.id,
          roundNumber: roundIndex + 1,
          state: RoundState.CLOSED,
          startedAt: input.startedAt ?? new Date(),
          revealedAt: input.startedAt ?? new Date(),
          revealedById: input.createdById,
          closedAt: input.startedAt ?? new Date(),
          ...stats,
        },
      });

      for (const [voterIndex, value] of values.entries()) {
        const voter = input.voters[voterIndex];
        if (!voter) continue;
        await prisma.vote.create({
          data: {
            roundId: round.id,
            userId: voter.id,
            value,
            numericValue: numeric(value),
          },
        });
      }
    }
  }

  // An active session opens on its first unfinished story.
  if (input.status === SessionStatus.ACTIVE && firstStoryId) {
    await prisma.planningSession.update({
      where: { id: session.id },
      data: { currentStoryId: firstStoryId },
    });
    await prisma.voteRound.create({
      data: { storyId: firstStoryId, roundNumber: 1, state: RoundState.VOTING },
    });
    await prisma.story.update({
      where: { id: firstStoryId },
      data: { status: StoryStatus.VOTING, votingStartedAt: new Date() },
    });
  }

  if (input.status === SessionStatus.COMPLETED && completedAt) {
    await prisma.sessionResult.create({
      data: {
        sessionId: session.id,
        totalStories: input.stories.length,
        estimatedStories: estimated,
        skippedStories: skipped,
        pendingStories: input.stories.length - estimated - skipped,
        durationMs: input.durationMinutes * 60_000,
        averageEstimate:
          estimateValues.length > 0
            ? Math.round(
                (estimateValues.reduce((sum, value) => sum + value, 0) /
                  estimateValues.length) *
                  100,
              ) / 100
            : null,
        consensusRate:
          estimated > 0 ? Math.round((consensusCount / estimated) * 1000) / 1000 : 0,
        totalRounds,
        participantCount: input.voters.length + input.observers.length,
        computedAt: completedAt,
      },
    });
  }
}

main()
  .catch((error: unknown) => {
    console.error('Seed failed:', error);
    process.exitCode = 1;
  })
  .finally(() => {
    void prisma.$disconnect();
  });
