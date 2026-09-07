import { TeamRole } from '@/generated/prisma/enums';

import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../api/errors';
import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES } from '../audit/actions';
import { recordAudit } from '../audit/log';
import {
  canCreateTeam,
  canDeleteTeam,
  canManageTeamMembers,
  canUpdateTeam,
  canViewTeam,
  isAdmin,
  type Actor,
  type TeamAuthContext,
} from '../auth/permissions';
import { prisma } from '../db';
import { env } from '../env';
import {
  createInviteToken,
  verifyInviteToken,
  INVITE_TTL_MS,
} from '../teams/invite-token';
import type { CreateTeamInput } from '../validation/team';

export interface TeamInviteDto {
  /** Path, not a URL: the browser knows which origin it is on. */
  path: string;
  teamName: string;
  expiresAt: string;
}

export interface TeamInvitePreviewDto {
  teamId: string;
  teamName: string;
  memberCount: number;
  /** Whoever is looking is already in this team. */
  alreadyMember: boolean;
}

/**
 * Team management.
 *
 * A team is the unit that owns sessions and gives analytics something to
 * aggregate over. Leads administer their own team; application admins can
 * administer any.
 */

const MEMBER_SELECT = {
  id: true,
  role: true,
  joinedAt: true,
  user: {
    select: { id: true, name: true, email: true, image: true, isGuest: true },
  },
} as const;

export interface TeamMemberDto {
  id: string;
  role: TeamRole;
  joinedAt: string;
  user: { id: string; name: string; email: string | null; image: string | null };
}

export interface TeamDto {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  createdAt: string;
  memberCount: number;
  sessionCount: number;
  members: TeamMemberDto[];
  viewerRole: TeamRole | null;
  viewerCanManage: boolean;
  /** Narrower than `viewerCanManage`: only the creator, or an admin. */
  viewerCanDelete: boolean;
}

/** What both read paths load, and all `toDto` needs. */
interface TeamRecord {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  createdAt: Date;
  createdById: string | null;
  members: Array<{
    id: string;
    role: TeamRole;
    joinedAt: Date;
    user: { id: string; name: string; email: string | null; image: string | null };
  }>;
  _count: { members: number; sessions: number };
}

const TEAM_INCLUDE = {
  members: { select: MEMBER_SELECT, orderBy: { joinedAt: 'asc' } },
  _count: { select: { members: true, sessions: true } },
} as const;

function toDto(team: TeamRecord, actor: Actor): TeamDto {
  const authContext = toAuthContext(team, actor.id);
  return {
    id: team.id,
    name: team.name,
    slug: team.slug,
    description: team.description,
    createdAt: team.createdAt.toISOString(),
    memberCount: team._count.members,
    sessionCount: team._count.sessions,
    members: team.members.map((member) => ({
      id: member.id,
      role: member.role,
      joinedAt: member.joinedAt.toISOString(),
      user: {
        id: member.user.id,
        name: member.user.name,
        email: member.user.email,
        image: member.user.image,
      },
    })),
    viewerRole: authContext.membershipRole,
    viewerCanManage: canManageTeamMembers(actor, authContext),
    viewerCanDelete: canDeleteTeam(actor, authContext),
  };
}

/** URL-safe slug, de-duplicated with a numeric suffix. */
async function allocateSlug(name: string): Promise<string> {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'team';

  for (let suffix = 0; suffix < 50; suffix += 1) {
    const candidate = suffix === 0 ? base : `${base}-${suffix + 1}`;
    const existing = await prisma.team.findUnique({
      where: { slug: candidate },
      select: { id: true },
    });
    if (!existing) return candidate;
  }
  throw new ConflictError('Could not create a unique team name. Try a different one.');
}

function toAuthContext(
  team: {
    createdById: string | null;
    members: Array<{ user: { id: string }; role: TeamRole }>;
  },
  actorId: string,
): TeamAuthContext {
  return {
    createdById: team.createdById,
    membershipRole:
      team.members.find((member) => member.user.id === actorId)?.role ?? null,
  };
}

export async function createTeam(actor: Actor, input: CreateTeamInput): Promise<TeamDto> {
  if (!canCreateTeam(actor)) {
    throw new ForbiddenError('Guests cannot create teams.');
  }

  const slug = await allocateSlug(input.name);

  // The creator is the lead. Any listed members join alongside them, and the
  // creator is filtered out so they are not added twice.
  const otherMemberIds = [...new Set(input.memberIds)].filter((id) => id !== actor.id);

  const team = await prisma.$transaction(async (tx) => {
    const created = await tx.team.create({
      data: {
        name: input.name,
        slug,
        description: input.description ?? null,
        createdById: actor.id,
        members: {
          create: [
            { userId: actor.id, role: TeamRole.LEAD },
            ...otherMemberIds.map((userId) => ({ userId, role: TeamRole.MEMBER })),
          ],
        },
      },
      select: { id: true },
    });

    await recordAudit(tx, {
      actorId: actor.id,
      action: AUDIT_ACTIONS.TEAM_CREATED,
      entityType: AUDIT_ENTITY_TYPES.TEAM,
      entityId: created.id,
      metadata: { name: input.name, memberCount: otherMemberIds.length + 1 },
    });

    return created;
  });

  return getTeam(actor, team.id);
}

export async function getTeam(actor: Actor, teamId: string): Promise<TeamDto> {
  const team = await prisma.team.findUnique({
    where: { id: teamId },
    include: TEAM_INCLUDE,
  });

  if (!team) throw new NotFoundError('That team could not be found.');

  if (!canViewTeam(actor, toAuthContext(team, actor.id))) {
    throw new ForbiddenError('You are not a member of this team.');
  }

  return toDto(team, actor);
}

export async function listTeamsForActor(actor: Actor): Promise<TeamDto[]> {
  const teams = await prisma.team.findMany({
    /*
     * A team you created stays on your list even once you are no longer in
     * it, matching `canViewTeam`. Without this, an emptied team would be
     * invisible to the one person besides an admin allowed to delete it.
     */
    where: isAdmin(actor)
      ? {}
      : {
          OR: [{ members: { some: { userId: actor.id } } }, { createdById: actor.id }],
        },
    include: TEAM_INCLUDE,
    orderBy: { name: 'asc' },
  });

  return teams.map((team) => toDto(team, actor));
}

async function loadTeamForManagement(actor: Actor, teamId: string) {
  const team = await prisma.team.findUnique({
    where: { id: teamId },
    include: { members: { select: MEMBER_SELECT } },
  });
  if (!team) throw new NotFoundError('That team could not be found.');
  return { team, authContext: toAuthContext(team, actor.id) };
}

export async function updateTeam(
  actor: Actor,
  teamId: string,
  input: { name?: string; description?: string | null },
): Promise<TeamDto> {
  const { authContext } = await loadTeamForManagement(actor, teamId);
  if (!canUpdateTeam(actor, authContext)) {
    throw new ForbiddenError('Only a team lead can change the team.');
  }

  await prisma.$transaction(async (tx) => {
    await tx.team.update({
      where: { id: teamId },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
      },
    });
    await recordAudit(tx, {
      actorId: actor.id,
      action: AUDIT_ACTIONS.TEAM_UPDATED,
      entityType: AUDIT_ENTITY_TYPES.TEAM,
      entityId: teamId,
      metadata: { changed: Object.keys(input) },
    });
  });

  return getTeam(actor, teamId);
}

export async function addTeamMember(
  actor: Actor,
  teamId: string,
  userId: string,
  role: TeamRole,
): Promise<TeamDto> {
  const { authContext } = await loadTeamForManagement(actor, teamId);
  if (!canManageTeamMembers(actor, authContext)) {
    throw new ForbiddenError('Only a team lead can add members.');
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, isGuest: true, isActive: true },
  });
  if (!user || !user.isActive) throw new NotFoundError('That person could not be found.');
  if (user.isGuest) {
    throw new ConflictError('Guest accounts cannot be added to a team.');
  }

  await prisma.$transaction(async (tx) => {
    await tx.teamMember.upsert({
      where: { teamId_userId: { teamId, userId } },
      create: { teamId, userId, role },
      update: { role },
    });
    await recordAudit(tx, {
      actorId: actor.id,
      action: AUDIT_ACTIONS.TEAM_MEMBER_ADDED,
      entityType: AUDIT_ENTITY_TYPES.TEAM,
      entityId: teamId,
      metadata: { userId, role },
    });
  });

  return getTeam(actor, teamId);
}

export async function updateTeamMemberRole(
  actor: Actor,
  teamId: string,
  userId: string,
  role: TeamRole,
): Promise<TeamDto> {
  const { team, authContext } = await loadTeamForManagement(actor, teamId);
  if (!canManageTeamMembers(actor, authContext)) {
    throw new ForbiddenError('Only a team lead can change member roles.');
  }

  // Demoting the last lead would leave the team unmanageable.
  if (role === TeamRole.MEMBER) {
    const leads = team.members.filter((member) => member.role === TeamRole.LEAD);
    if (leads.length === 1 && leads[0]?.user.id === userId) {
      throw new ConflictError(
        'A team needs at least one lead. Promote someone else first.',
      );
    }
  }

  await prisma.$transaction(async (tx) => {
    await tx.teamMember.update({
      where: { teamId_userId: { teamId, userId } },
      data: { role },
    });
    await recordAudit(tx, {
      actorId: actor.id,
      action: AUDIT_ACTIONS.TEAM_MEMBER_ROLE_CHANGED,
      entityType: AUDIT_ENTITY_TYPES.TEAM,
      entityId: teamId,
      metadata: { userId, role },
    });
  });

  return getTeam(actor, teamId);
}

export async function removeTeamMember(
  actor: Actor,
  teamId: string,
  userId: string,
): Promise<TeamDto> {
  const { team, authContext } = await loadTeamForManagement(actor, teamId);
  if (!canManageTeamMembers(actor, authContext)) {
    throw new ForbiddenError('Only a team lead can remove members.');
  }

  const leads = team.members.filter((member) => member.role === TeamRole.LEAD);
  if (leads.length === 1 && leads[0]?.user.id === userId) {
    throw new ConflictError(
      'A team needs at least one lead. Promote someone else first.',
    );
  }

  await prisma.$transaction(async (tx) => {
    const deleted = await tx.teamMember.deleteMany({ where: { teamId, userId } });
    if (deleted.count === 0) throw new NotFoundError('That person is not in this team.');

    await recordAudit(tx, {
      actorId: actor.id,
      action: AUDIT_ACTIONS.TEAM_MEMBER_REMOVED,
      entityType: AUDIT_ENTITY_TYPES.TEAM,
      entityId: teamId,
      metadata: { userId },
    });
  });

  return getTeam(actor, teamId);
}

export async function deleteTeam(actor: Actor, teamId: string): Promise<void> {
  const { team, authContext } = await loadTeamForManagement(actor, teamId);
  if (!canDeleteTeam(actor, authContext)) {
    throw new ForbiddenError('Only the team creator or an admin can delete a team.');
  }

  await prisma.$transaction(async (tx) => {
    await recordAudit(tx, {
      actorId: actor.id,
      action: AUDIT_ACTIONS.TEAM_DELETED,
      entityType: AUDIT_ENTITY_TYPES.TEAM,
      entityId: teamId,
      metadata: { name: team.name },
    });
    // Sessions survive: their teamId is ON DELETE SET NULL, so history is
    // preserved even when the team that ran them is gone.
    await tx.team.delete({ where: { id: teamId } });
  });
}

/** Directory used by the "add member" picker. Excludes guests. */
export async function searchAssignableUsers(
  actor: Actor,
  query: string,
): Promise<
  Array<{ id: string; name: string; email: string | null; image: string | null }>
> {
  if (actor.isGuest) throw new ForbiddenError('Guests cannot browse the directory.');

  return prisma.user.findMany({
    where: {
      isGuest: false,
      isActive: true,
      ...(query
        ? {
            OR: [
              { name: { contains: query, mode: 'insensitive' } },
              { email: { contains: query, mode: 'insensitive' } },
            ],
          }
        : {}),
    },
    select: { id: true, name: true, email: true, image: true },
    orderBy: { name: 'asc' },
    take: 20,
  });
}

// ---------------------------------------------------------------------------
// Invite links
// ---------------------------------------------------------------------------

/**
 * Mint a link that puts whoever opens it into this team.
 *
 * Anyone who can add members can invite; the link is how you add someone who
 * does not have an account yet, and gating it more tightly than the search
 * would only push people back to asking an admin.
 */
export async function createTeamInvite(
  actor: Actor,
  teamId: string,
): Promise<TeamInviteDto> {
  const { team, authContext } = await loadTeamForManagement(actor, teamId);
  if (!canManageTeamMembers(actor, authContext)) {
    throw new ForbiddenError('Only a team lead can invite people.');
  }

  const expiresAt = Date.now() + INVITE_TTL_MS;
  const token = createInviteToken({ teamId, expiresAt }, env().AUTH_SECRET);

  await prisma.$transaction(async (tx) => {
    await recordAudit(tx, {
      actorId: actor.id,
      action: AUDIT_ACTIONS.TEAM_INVITE_CREATED,
      entityType: AUDIT_ENTITY_TYPES.TEAM,
      entityId: teamId,
      // The token itself is a credential and is never written down.
      metadata: { expiresAt: new Date(expiresAt).toISOString() },
    });
  });

  return {
    path: `/invite/${token}`,
    teamName: team.name,
    expiresAt: new Date(expiresAt).toISOString(),
  };
}

/**
 * What the landing page may show about an invite before anyone accepts it.
 *
 * A team name and a member count, and only for a token that verifies - an
 * invalid or expired link tells the reader nothing about which teams exist.
 */
export async function previewTeamInvite(
  actor: Actor | null,
  token: string,
): Promise<TeamInvitePreviewDto | null> {
  const payload = verifyInviteToken(token, env().AUTH_SECRET);
  if (!payload) return null;

  const team = await prisma.team.findUnique({
    where: { id: payload.teamId },
    select: { id: true, name: true, _count: { select: { members: true } } },
  });

  if (!team) return null;

  const alreadyMember = actor
    ? (await prisma.teamMember.count({
        where: { teamId: team.id, userId: actor.id },
      })) > 0
    : false;

  return {
    teamId: team.id,
    teamName: team.name,
    memberCount: team._count.members,
    alreadyMember,
  };
}

/**
 * Take up an invite.
 *
 * Always as a MEMBER, and idempotent: opening the link twice, or opening one
 * for a team you are already a lead of, changes nothing about your role.
 */
export async function acceptTeamInvite(actor: Actor, token: string): Promise<TeamDto> {
  const payload = verifyInviteToken(token, env().AUTH_SECRET);
  if (!payload) {
    throw new BadRequestError(
      'That invite link is not valid any more. Ask for a new one.',
    );
  }

  if (actor.isGuest) {
    throw new ForbiddenError('Create an account to join a team.');
  }

  const team = await prisma.team.findUnique({
    where: { id: payload.teamId },
    select: { id: true },
  });
  if (!team) throw new NotFoundError('That team could not be found.');

  await prisma.$transaction(async (tx) => {
    const existing = await tx.teamMember.findUnique({
      where: { teamId_userId: { teamId: team.id, userId: actor.id } },
      select: { id: true },
    });
    if (existing) return;

    await tx.teamMember.create({
      data: { teamId: team.id, userId: actor.id, role: TeamRole.MEMBER },
    });

    await recordAudit(tx, {
      actorId: actor.id,
      action: AUDIT_ACTIONS.TEAM_INVITE_ACCEPTED,
      entityType: AUDIT_ENTITY_TYPES.TEAM,
      entityId: team.id,
      metadata: { userId: actor.id },
    });
  });

  return getTeam(actor, team.id);
}
