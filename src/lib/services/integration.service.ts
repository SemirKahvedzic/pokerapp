import {
  IntegrationProvider,
  IntegrationScope,
  StoryStatus,
} from '@/generated/prisma/enums';

import { JiraClient } from '@/integrations/jira/client';
import { issueToStoryInput } from '@/integrations/jira/mapper';
import {
  IntegrationError,
  type IssueSearchOptions,
  type IssueTrackerProvider,
  type TrackerBoard,
  type TrackerIssue,
  type TrackerIssueType,
  type TrackerProject,
  type TrackerSprint,
} from '@/integrations/types';

import { ConflictError, ForbiddenError, NotFoundError } from '../api/errors';
import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES } from '../audit/actions';
import { recordAudit, recordAuditSafely } from '../audit/log';
import {
  canManageIntegration,
  canPushEstimates,
  isAdmin,
  type Actor,
} from '../auth/permissions';
import { decryptSecret, encryptSecret, maskSecret } from '../crypto/secret-box';
import { prisma } from '../db';
import { toAuthContext } from '../session/snapshot';
import { createStories } from './story.service';

/**
 * Issue-tracker integrations.
 *
 * The service owns credential storage and authorization; the provider owns
 * the protocol. Swapping Jira for another tracker means adding a case to
 * `providerFor` - nothing above this layer changes.
 */

export interface IntegrationSummary {
  id: string;
  provider: IntegrationProvider;
  name: string;
  baseUrl: string;
  accountEmail: string;
  defaultProjectKey: string | null;
  isActive: boolean;
  /** Masked, never the token itself. */
  tokenHint: string;
  teamId: string | null;
  lastUsedAt: string | null;
}

/** An integration plus who it belongs to, for the admin page only. */
export interface AdminIntegrationSummary extends IntegrationSummary {
  readonly ownerName: string | null;
  readonly ownerEmail: string | null;
  readonly teamName: string | null;
}

function toSummary(record: {
  id: string;
  provider: IntegrationProvider;
  name: string;
  baseUrl: string;
  accountEmail: string;
  defaultProjectKey: string | null;
  isActive: boolean;
  teamId: string | null;
  lastUsedAt: Date | null;
}): IntegrationSummary {
  return {
    id: record.id,
    provider: record.provider,
    name: record.name,
    baseUrl: record.baseUrl,
    accountEmail: record.accountEmail,
    defaultProjectKey: record.defaultProjectKey,
    isActive: record.isActive,
    // A fixed mask, not derived from the real token: even its length is a hint.
    tokenHint: maskSecret('••••••••'),
    teamId: record.teamId,
    lastUsedAt: record.lastUsedAt?.toISOString() ?? null,
  };
}

/** Build a live client for a stored integration. */
function providerFor(record: {
  provider: IntegrationProvider;
  baseUrl: string;
  accountEmail: string;
  encryptedToken: string;
}): IssueTrackerProvider {
  const credentials = {
    baseUrl: record.baseUrl,
    accountEmail: record.accountEmail,
    apiToken: decryptSecret(record.encryptedToken),
  };

  switch (record.provider) {
    case IntegrationProvider.JIRA:
      return new JiraClient(credentials);
  }
}

async function teamAuthContext(actor: Actor, teamId: string | null) {
  if (!teamId) {
    // An organisation-wide integration is administrator territory.
    return { createdById: null, membershipRole: null };
  }
  const team = await prisma.team.findUnique({
    where: { id: teamId },
    select: {
      createdById: true,
      members: { where: { userId: actor.id }, select: { role: true } },
    },
  });
  if (!team) throw new NotFoundError('That team could not be found.');
  return {
    createdById: team.createdById,
    membershipRole: team.members[0]?.role ?? null,
  };
}

export interface ConnectIntegrationInput {
  provider: IntegrationProvider;
  name: string;
  baseUrl: string;
  accountEmail: string;
  apiToken: string;
  teamId: string | null;
  defaultProjectKey?: string | null;
}

export async function connectIntegration(
  actor: Actor,
  input: ConnectIntegrationInput,
): Promise<IntegrationSummary> {
  const context = await teamAuthContext(actor, input.teamId);
  if (!canManageIntegration(actor, context)) {
    throw new ForbiddenError(
      'Only a team lead or an administrator can connect a tracker.',
    );
  }

  // Verify before storing: a credential that does not work is worse than none,
  // because it fails later in front of the whole team.
  const client = providerFor({
    provider: input.provider,
    baseUrl: input.baseUrl,
    accountEmail: input.accountEmail,
    encryptedToken: encryptSecret(input.apiToken),
  });
  await client.verify();

  const record = await prisma.$transaction(async (tx) => {
    const created = await tx.integration.create({
      data: {
        provider: input.provider,
        scope: input.teamId ? IntegrationScope.TEAM : IntegrationScope.ORGANIZATION,
        teamId: input.teamId,
        ownerId: actor.id,
        name: input.name,
        baseUrl: input.baseUrl.replace(/\/+$/, ''),
        accountEmail: input.accountEmail,
        encryptedToken: encryptSecret(input.apiToken),
        defaultProjectKey: input.defaultProjectKey ?? null,
      },
    });

    await recordAudit(tx, {
      actorId: actor.id,
      action: AUDIT_ACTIONS.INTEGRATION_CONNECTED,
      entityType: AUDIT_ENTITY_TYPES.INTEGRATION,
      entityId: created.id,
      // Never the token.
      metadata: { provider: input.provider, baseUrl: created.baseUrl },
    });

    return created;
  });

  return toSummary(record);
}

/**
 * The trackers this person may use: their own, and their teams'.
 *
 * An administrator is not special here, though they used to be. Being able to
 * administer the instance is not a reason for a colleague's Jira token to
 * appear in your own settings, under a Disconnect button, indistinguishable
 * from your own connection - and worse, to be selectable in the import dialog,
 * where every estimate pushed back would land in Jira's history under their
 * name. Oversight of every connection lives on the admin page instead, where
 * each row says whose it is.
 */
export async function listIntegrations(actor: Actor): Promise<IntegrationSummary[]> {
  const records = await prisma.integration.findMany({
    where: {
      OR: [{ ownerId: actor.id }, { team: { members: { some: { userId: actor.id } } } }],
    },
    orderBy: { createdAt: 'desc' },
  });

  return records.map(toSummary);
}

/**
 * Every connection in the instance, for the admin page.
 *
 * Carries the owner so a row can be attributed. Still no token, masked or
 * otherwise - `toSummary` never returns one and this is not the place to
 * start.
 */
export async function listAllIntegrations(
  actor: Actor,
): Promise<AdminIntegrationSummary[]> {
  if (!isAdmin(actor)) {
    throw new ForbiddenError('Only an administrator can see every tracker.');
  }

  const records = await prisma.integration.findMany({
    orderBy: { createdAt: 'desc' },
    include: {
      owner: { select: { name: true, email: true } },
      team: { select: { name: true } },
    },
  });

  return records.map((record) => ({
    ...toSummary(record),
    ownerName: record.owner?.name ?? null,
    ownerEmail: record.owner?.email ?? null,
    teamName: record.team?.name ?? null,
  }));
}

export async function disconnectIntegration(actor: Actor, id: string): Promise<void> {
  const record = await prisma.integration.findUnique({ where: { id } });
  if (!record) throw new NotFoundError('That integration could not be found.');

  const context = await teamAuthContext(actor, record.teamId);
  if (!canManageIntegration(actor, context)) {
    throw new ForbiddenError(
      'Only a team lead or an administrator can disconnect a tracker.',
    );
  }

  await prisma.$transaction(async (tx) => {
    await recordAudit(tx, {
      actorId: actor.id,
      action: AUDIT_ACTIONS.INTEGRATION_DISCONNECTED,
      entityType: AUDIT_ENTITY_TYPES.INTEGRATION,
      entityId: id,
      metadata: { provider: record.provider },
    });
    await tx.integration.delete({ where: { id } });
  });
}

/**
 * Load an integration the actor may use, and stamp it as used.
 *
 * Named `resolve…` rather than `use…`: a `use` prefix on a server function
 * reads as a React hook to both people and lint rules.
 */
async function resolveIntegration(actor: Actor, id: string) {
  const record = await prisma.integration.findUnique({ where: { id } });
  if (!record) throw new NotFoundError('That integration could not be found.');
  if (!record.isActive) throw new ConflictError('That integration is disabled.');

  /*
   * Owner or team member. An admin is deliberately not exempt: using someone
   * else's connection writes to Jira as them, and no amount of local authority
   * makes that anything other than confusing in the tracker's history. Admins
   * can still see and disconnect any of them - see `listAllIntegrations` and
   * `disconnectIntegration` - they just cannot act through one.
   */
  const context = await teamAuthContext(actor, record.teamId);
  const isMember = context.membershipRole !== null || record.ownerId === actor.id;
  if (!isMember) {
    throw new ForbiddenError('You do not have access to that integration.');
  }

  await prisma.integration.update({
    where: { id },
    data: { lastUsedAt: new Date() },
  });

  return { record, client: providerFor(record) };
}

export async function listTrackerProjects(
  actor: Actor,
  integrationId: string,
): Promise<TrackerProject[]> {
  const { client } = await resolveIntegration(actor, integrationId);
  return client.listProjects();
}

/**
 * The boards of a project.
 *
 * Empty for a tracker that has no such concept, which the dialog reads as
 * "hide the picker" - the alternative would be a provider inventing a board
 * per project so the shape lines up, and a picker with one meaningless entry.
 */
export async function listTrackerBoards(
  actor: Actor,
  integrationId: string,
  projectKey?: string,
): Promise<TrackerBoard[]> {
  const { client } = await resolveIntegration(actor, integrationId);
  return client.listBoards ? client.listBoards(projectKey) : [];
}

/**
 * The issue types a project uses, sub-tasks left out.
 *
 * Empty for a tracker without the concept, which the dialog reads as "hide the
 * picker" - the same contract as boards.
 */
export async function listTrackerIssueTypes(
  actor: Actor,
  integrationId: string,
  projectKey: string,
): Promise<TrackerIssueType[]> {
  const { client } = await resolveIntegration(actor, integrationId);
  if (!client.listIssueTypes) return [];

  const types = await client.listIssueTypes(projectKey);
  return types.filter((type) => !type.subtask);
}

/** The active and upcoming sprints on one board. Empty for a kanban board. */
export async function listTrackerSprints(
  actor: Actor,
  integrationId: string,
  boardId: string,
): Promise<TrackerSprint[]> {
  const { client } = await resolveIntegration(actor, integrationId);
  return client.listSprints ? client.listSprints(boardId) : [];
}

export async function searchTrackerIssues(
  actor: Actor,
  integrationId: string,
  options: IssueSearchOptions,
): Promise<TrackerIssue[]> {
  const { client } = await resolveIntegration(actor, integrationId);
  return client.searchIssues(options);
}

/**
 * Import selected issues as stories.
 *
 * Duplicates are skipped rather than rejected, so re-running an import after
 * the backlog has grown tops the session up instead of failing.
 */
export async function importIssues(
  actor: Actor,
  input: { sessionId: string; integrationId: string; issueKeys: readonly string[] },
): Promise<{ imported: number; skipped: number }> {
  const { record, client } = await resolveIntegration(actor, input.integrationId);

  /*
   * Ask for these keys by name.
   *
   * This used to re-run the browse search unfiltered, take the first hundred
   * results and keep the ones whose key matched. On any real instance the
   * issues the moderator had just ticked were rarely in that hundred, and the
   * import failed with "none of those issues could be found" - having listed
   * them a moment earlier.
   */
  const selected = await client.searchIssues({
    keys: input.issueKeys,
    limit: input.issueKeys.length,
  });

  if (selected.length === 0) {
    throw new NotFoundError('None of those issues could be found in the tracker.');
  }

  // createStories authorizes against the session and skips existing keys.
  const result = await createStories(
    actor,
    input.sessionId,
    selected.map(issueToStoryInput),
    { source: record.provider, integrationId: record.id },
  );

  return {
    imported: result.created,
    skipped: selected.length - result.created,
  };
}

/**
 * What happened to one story when the session's estimates were pushed.
 *
 * Every story in the session appears, including the ones nothing was done to.
 * A push that silently reported "3 pushed" out of eleven stories would leave
 * the moderator to work out which eight and why.
 */
export interface EstimatePushOutcome {
  readonly storyId: string;
  readonly title: string;
  readonly issueKey: string | null;
  readonly estimate: number | null;
  readonly state: 'pushed' | 'skipped' | 'failed';
  /** Present unless the state is `pushed`. Safe to show a moderator. */
  readonly reason?: string;
}

export interface EstimatePushReport {
  readonly pushed: number;
  readonly skipped: number;
  readonly failed: number;
  readonly stories: readonly EstimatePushOutcome[];
}

/**
 * A connection the actor may use.
 *
 * The client is made on first use rather than up front: building one decrypts
 * a token, and a session with nothing to push should not decrypt anything at
 * all.
 */
interface PushTarget {
  readonly id: string;
  readonly baseUrl: string;
  readonly provider: IntegrationProvider;
  client(): IssueTrackerProvider;
}

/**
 * Which connection can carry a story's estimate back.
 *
 * First the one it was imported through, if the actor may still use it. Then
 * any connection of their own to the same site, because an issue key means
 * something only on the site it came from - a different Jira with a
 * coincidentally identical key is somebody else's issue. Nothing else.
 */
function targetForStory(
  story: { integrationId: string | null; externalUrl: string | null },
  targets: readonly PushTarget[],
): PushTarget | null {
  const own = targets.find((target) => target.id === story.integrationId);
  if (own) return own;

  const site = story.externalUrl;
  if (!site) return null;
  return targets.find((target) => site.startsWith(`${target.baseUrl}/`)) ?? null;
}

/**
 * Push every agreed estimate in a session to the tracker.
 *
 * Deliberately not part of `completeSession`. Finishing a session is a
 * transaction that must not wait on a third party - one unreachable Jira and
 * fifteen seconds per issue would hold the room open, or worse, roll the
 * completion back. So the room finishes first and asks for this second, and a
 * failure here costs nothing: the estimates are already recorded, and the
 * summary page offers the retry.
 *
 * Sequential on purpose. Jira writes one issue per request and a burst of
 * forty parallel PUTs is how an integration gets rate-limited.
 */
export async function pushSessionEstimates(
  actor: Actor,
  sessionId: string,
): Promise<EstimatePushReport> {
  const session = await prisma.planningSession.findUnique({
    where: { id: sessionId },
    select: {
      id: true,
      createdById: true,
      status: true,
      allowObservers: true,
      participants: { select: { userId: true, role: true } },
      stories: {
        orderBy: { position: 'asc' },
        select: {
          id: true,
          title: true,
          status: true,
          externalKey: true,
          externalUrl: true,
          integrationId: true,
          finalNumericEstimate: true,
          finalizedAt: true,
          estimatePushedAt: true,
        },
      },
    },
  });

  if (!session) throw new NotFoundError('This planning session could not be found.');

  if (!canPushEstimates(actor, toAuthContext(session, actor.id))) {
    throw new ForbiddenError(
      'Only the session moderator can write estimates back to the tracker.',
    );
  }

  // The connections this actor may use, resolved once for the whole batch.
  const usable = await prisma.integration.findMany({
    where: {
      isActive: true,
      OR: [{ ownerId: actor.id }, { team: { members: { some: { userId: actor.id } } } }],
    },
  });

  const targets: PushTarget[] = usable.map((record) => {
    let client: IssueTrackerProvider | null = null;
    return {
      id: record.id,
      baseUrl: record.baseUrl,
      provider: record.provider,
      client: () => (client ??= providerFor(record)),
    };
  });

  const outcomes: EstimatePushOutcome[] = [];

  for (const story of session.stories) {
    const base = {
      storyId: story.id,
      title: story.title,
      issueKey: story.externalKey,
      estimate: story.finalNumericEstimate,
    };

    const skip = (reason: string) =>
      outcomes.push({ ...base, state: 'skipped' as const, reason });

    if (!story.externalKey) {
      skip('Not linked to a tracker issue');
      continue;
    }
    if (story.status !== StoryStatus.ESTIMATED || story.finalNumericEstimate === null) {
      // Also every story in a T-shirt session: that scale has no number to
      // put in a points field, by design.
      skip('No numeric estimate to write');
      continue;
    }
    if (
      story.estimatePushedAt &&
      story.finalizedAt &&
      story.finalizedAt <= story.estimatePushedAt
    ) {
      skip('Already up to date');
      continue;
    }

    const target = targetForStory(story, targets);
    if (!target) {
      skip('No tracker connection of yours can reach this issue');
      continue;
    }
    const client = target.client();
    if (!client.pushEstimate) {
      skip('That tracker cannot accept estimates');
      continue;
    }

    try {
      await client.pushEstimate(story.externalKey, story.finalNumericEstimate);

      await prisma.story.update({
        where: { id: story.id },
        data: { estimatePushedAt: new Date() },
      });

      await recordAuditSafely({
        actorId: actor.id,
        action: AUDIT_ACTIONS.ESTIMATE_PUSHED,
        entityType: AUDIT_ENTITY_TYPES.STORY,
        entityId: story.id,
        sessionId,
        metadata: {
          issueKey: story.externalKey,
          estimate: story.finalNumericEstimate,
        },
      });

      outcomes.push({ ...base, state: 'pushed' });
    } catch (error) {
      // One unreachable issue must not abandon the rest of the session.
      outcomes.push({
        ...base,
        state: 'failed',
        reason:
          error instanceof IntegrationError
            ? error.message
            : 'The tracker rejected the write.',
      });
      if (!(error instanceof IntegrationError)) {
        console.error('Pushing an estimate failed', error);
      }
    }

    await prisma.integration.update({
      where: { id: target.id },
      data: { lastUsedAt: new Date() },
    });
  }

  return {
    pushed: outcomes.filter((entry) => entry.state === 'pushed').length,
    skipped: outcomes.filter((entry) => entry.state === 'skipped').length,
    failed: outcomes.filter((entry) => entry.state === 'failed').length,
    stories: outcomes,
  };
}

/**
 * Write an agreed estimate back to the tracker.
 *
 * Best-effort by design: the estimate is already recorded here, and a tracker
 * being unreachable must not undo the team's decision. Failures surface to
 * the caller so the UI can offer a retry.
 */
export async function pushEstimateToTracker(
  actor: Actor,
  input: { storyId: string; integrationId: string },
): Promise<void> {
  const story = await prisma.story.findUnique({
    where: { id: input.storyId },
    select: {
      externalKey: true,
      finalNumericEstimate: true,
      status: true,
      sessionId: true,
    },
  });

  if (!story) throw new NotFoundError('That story could not be found.');
  if (!story.externalKey) {
    throw new ConflictError('This story is not linked to a tracker issue.');
  }
  if (story.status !== StoryStatus.ESTIMATED || story.finalNumericEstimate === null) {
    throw new ConflictError('Finish estimating this story before pushing the result.');
  }

  const { client } = await resolveIntegration(actor, input.integrationId);

  if (!client.pushEstimate) {
    throw new IntegrationError('This tracker cannot accept estimates.', 409);
  }

  await client.pushEstimate(story.externalKey, story.finalNumericEstimate);

  await prisma.story.update({
    where: { id: input.storyId },
    data: { estimatePushedAt: new Date() },
  });

  await recordAuditSafely({
    actorId: actor.id,
    action: AUDIT_ACTIONS.ESTIMATE_PUSHED,
    entityType: AUDIT_ENTITY_TYPES.STORY,
    entityId: input.storyId,
    sessionId: story.sessionId,
    metadata: { issueKey: story.externalKey, estimate: story.finalNumericEstimate },
  });
}
