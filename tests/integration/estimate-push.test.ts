import { describe, expect, it } from 'vitest';

import {
  EstimationScaleType,
  IntegrationProvider,
  IntegrationScope,
  StoryStatus,
} from '@/generated/prisma/enums';
import { ForbiddenError } from '@/lib/api/errors';
import { encryptSecret } from '@/lib/crypto/secret-box';
import { prisma } from '@/lib/db';
import { pushSessionEstimates } from '@/lib/services/integration.service';
import { createSession } from '@/lib/services/session.service';

import { makeUser } from './factories';

/**
 * Writing the session's estimates back to the tracker.
 *
 * Which stories are eligible, and what the moderator is told about the rest.
 * The happy path needs a Jira to write to, so it is exercised against a stub
 * server through the UI instead; what is pinned here is everything that can
 * be decided without one - and that a tracker nobody can reach produces a
 * report rather than an exception, because the estimates are already recorded
 * and the session must still close.
 */

/** An unroutable address: any request to it fails immediately. */
const NOWHERE = 'http://127.0.0.1:9';

async function makeConnection(ownerId: string, baseUrl = NOWHERE): Promise<string> {
  const record = await prisma.integration.create({
    data: {
      provider: IntegrationProvider.JIRA,
      scope: IntegrationScope.ORGANIZATION,
      ownerId,
      name: 'Jira',
      baseUrl,
      accountEmail: 'owner@example.com',
      encryptedToken: encryptSecret('api-token'),
    },
    select: { id: true },
  });
  return record.id;
}

async function makeSession(moderatorId: string): Promise<string> {
  const session = await createSession(
    { id: moderatorId, globalRole: 'MEMBER', isGuest: false },
    {
      name: 'Sprint 42',
      description: null,
      teamId: null,
      scaleType: EstimationScaleType.FIBONACCI,
      password: null,
      autoReveal: true,
      allowObservers: true,
      anonymousVoting: false,
      allowGuests: true,
      pushEstimates: true,
      view: 'STANDARD',
      timerMode: 'COUNT_UP',
      perStorySeconds: null,
    },
  );
  return session.session.id;
}

interface StoryOptions {
  readonly externalKey?: string | null;
  readonly integrationId?: string | null;
  readonly estimate?: number | null;
  readonly pushedAt?: Date | null;
}

let position = 0;

async function addStory(sessionId: string, options: StoryOptions = {}): Promise<string> {
  position += 1;
  const estimated = options.estimate !== undefined && options.estimate !== null;
  const story = await prisma.story.create({
    data: {
      sessionId,
      position,
      title: options.externalKey ?? `Story ${position}`,
      externalKey: options.externalKey ?? null,
      externalUrl: options.externalKey
        ? `${NOWHERE}/browse/${options.externalKey}`
        : null,
      integrationId: options.integrationId ?? null,
      status: estimated ? StoryStatus.ESTIMATED : StoryStatus.PENDING,
      finalEstimate: estimated ? String(options.estimate) : null,
      finalNumericEstimate: options.estimate ?? null,
      finalizedAt: estimated ? new Date(Date.now() - 60_000) : null,
      estimatePushedAt: options.pushedAt ?? null,
    },
    select: { id: true },
  });
  return story.id;
}

const reasonFor = (
  report: Awaited<ReturnType<typeof pushSessionEstimates>>,
  storyId: string,
) => report.stories.find((story) => story.storyId === storyId);

describe('pushSessionEstimates', () => {
  it('refuses anyone who is not the moderator', async () => {
    const moderator = await makeUser();
    const bystander = await makeUser();
    const sessionId = await makeSession(moderator.id);

    await expect(pushSessionEstimates(bystander, sessionId)).rejects.toBeInstanceOf(
      ForbiddenError,
    );
  });

  it('says why each story was passed over', async () => {
    const moderator = await makeUser();
    const connectionId = await makeConnection(moderator.id);
    const sessionId = await makeSession(moderator.id);

    const handTyped = await addStory(sessionId, { estimate: 5 });
    const notEstimated = await addStory(sessionId, { externalKey: 'SOFT-1' });
    const alreadyPushed = await addStory(sessionId, {
      externalKey: 'SOFT-2',
      integrationId: connectionId,
      estimate: 8,
      pushedAt: new Date(),
    });

    const report = await pushSessionEstimates(moderator, sessionId);

    expect(reasonFor(report, handTyped)?.reason).toBe('Not linked to a tracker issue');
    expect(reasonFor(report, notEstimated)?.reason).toBe('No numeric estimate to write');
    expect(reasonFor(report, alreadyPushed)?.reason).toBe('Already up to date');
    expect(report.pushed).toBe(0);
    expect(report.failed).toBe(0);
    expect(report.skipped).toBe(3);
  });

  it('will not reach for a connection the moderator cannot use', async () => {
    const moderator = await makeUser();
    const someoneElse = await makeUser();
    const theirs = await makeConnection(someoneElse.id);
    const sessionId = await makeSession(moderator.id);

    const story = await addStory(sessionId, {
      externalKey: 'SOFT-3',
      integrationId: theirs,
      estimate: 3,
    });

    const report = await pushSessionEstimates(moderator, sessionId);

    expect(reasonFor(report, story)?.reason).toBe(
      'No tracker connection of yours can reach this issue',
    );
  });

  it('falls back to the moderator own connection to the same site', async () => {
    const moderator = await makeUser();
    const someoneElse = await makeUser();
    const theirs = await makeConnection(someoneElse.id);
    // Same Jira site, this time reachable by the moderator.
    await makeConnection(moderator.id);
    const sessionId = await makeSession(moderator.id);

    const story = await addStory(sessionId, {
      externalKey: 'SOFT-4',
      integrationId: theirs,
      estimate: 5,
    });

    const report = await pushSessionEstimates(moderator, sessionId);

    // Got as far as the tracker, which is the point: not skipped for want of
    // a connection. The write itself cannot succeed against a dead address.
    expect(reasonFor(report, story)?.state).toBe('failed');
  });

  it('reports an unreachable tracker instead of throwing', async () => {
    const moderator = await makeUser();
    const connectionId = await makeConnection(moderator.id);
    const sessionId = await makeSession(moderator.id);

    const story = await addStory(sessionId, {
      externalKey: 'SOFT-5',
      integrationId: connectionId,
      estimate: 13,
    });

    const report = await pushSessionEstimates(moderator, sessionId);

    expect(report.failed).toBe(1);
    expect(reasonFor(report, story)?.state).toBe('failed');
    expect(reasonFor(report, story)?.reason).toContain('could not reach');
    // Nothing was recorded as pushed, so a retry will try again.
    const after = await prisma.story.findUniqueOrThrow({
      where: { id: story },
      select: { estimatePushedAt: true },
    });
    expect(after.estimatePushedAt).toBeNull();
  });
});
