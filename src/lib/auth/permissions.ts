import {
  GlobalRole,
  ParticipantRole,
  SessionStatus,
  TeamRole,
} from '@/generated/prisma/enums';

import { isSessionLive } from '../session/state-machine';

/**
 * Authorization rules.
 *
 * Pure predicates over an actor and the minimum context needed to decide.
 * Every mutating endpoint calls one of these on the server; the client uses
 * the same functions only to decide what to *render*, never to grant access.
 *
 * Admin scope is deliberately narrow. An application admin can see, export and
 * delete any session because they administer the product, but they cannot
 * seize the moderator controls of a meeting they are not part of - that would
 * let them reveal votes in a session they were never invited to.
 */

export interface Actor {
  readonly id: string;
  readonly globalRole: GlobalRole;
  readonly isGuest: boolean;
}

export interface SessionAuthContext {
  readonly createdById: string;
  readonly status: SessionStatus;
  readonly allowObservers: boolean;
  /** The actor's role in this session, or null when they have not joined. */
  readonly participantRole: ParticipantRole | null;
}

export interface TeamAuthContext {
  readonly createdById: string | null;
  /** The actor's membership role, or null when they are not a member. */
  readonly membershipRole: TeamRole | null;
}

// ---------------------------------------------------------------------------
// Global
// ---------------------------------------------------------------------------

export function isAdmin(actor: Actor): boolean {
  return actor.globalRole === GlobalRole.ADMIN;
}

/** Guests exist only for the session they joined and own nothing. */
export function canCreateSession(actor: Actor): boolean {
  return !actor.isGuest;
}

export function canCreateTeam(actor: Actor): boolean {
  return !actor.isGuest;
}

export function canViewAnalytics(actor: Actor): boolean {
  return !actor.isGuest;
}

// ---------------------------------------------------------------------------
// Sessions
// ---------------------------------------------------------------------------

/** The creator, or anyone explicitly promoted to moderator in the room. */
export function isSessionModerator(actor: Actor, ctx: SessionAuthContext): boolean {
  return (
    ctx.createdById === actor.id || ctx.participantRole === ParticipantRole.MODERATOR
  );
}

export function canViewSession(actor: Actor, ctx: SessionAuthContext): boolean {
  return isAdmin(actor) || ctx.participantRole !== null || ctx.createdById === actor.id;
}

export function canJoinSession(actor: Actor, ctx: SessionAuthContext): boolean {
  if (ctx.status === SessionStatus.CANCELLED) return false;
  // A completed session is readable history, but nobody new walks into it.
  if (ctx.status === SessionStatus.COMPLETED) return false;
  if (actor.isGuest && !ctx.allowObservers && ctx.participantRole === null) {
    // Guests may still join as voters; observer restrictions are applied when
    // the requested role is resolved, not here.
    return true;
  }
  return true;
}

/**
 * Observers never vote - that is the whole point of the role. Voting also
 * requires the session to be live, so a paused or finished session is
 * read-only for everyone.
 */
export function canVote(actor: Actor, ctx: SessionAuthContext): boolean {
  if (!isSessionLive(ctx.status)) return false;
  return (
    ctx.participantRole === ParticipantRole.VOTER ||
    ctx.participantRole === ParticipantRole.MODERATOR
  );
}

/** Reveal, reset, re-vote, finalize, skip, navigate stories, drive the timer. */
export function canModerateSession(actor: Actor, ctx: SessionAuthContext): boolean {
  if (!isSessionLive(ctx.status)) return false;
  return isSessionModerator(actor, ctx);
}

export function canManageStories(actor: Actor, ctx: SessionAuthContext): boolean {
  if (ctx.status === SessionStatus.COMPLETED || ctx.status === SessionStatus.CANCELLED) {
    return false;
  }
  return isSessionModerator(actor, ctx);
}

export function canUpdateSession(actor: Actor, ctx: SessionAuthContext): boolean {
  if (ctx.status === SessionStatus.COMPLETED || ctx.status === SessionStatus.CANCELLED) {
    return false;
  }
  return isSessionModerator(actor, ctx);
}

export function canStartSession(actor: Actor, ctx: SessionAuthContext): boolean {
  return ctx.status === SessionStatus.DRAFT && isSessionModerator(actor, ctx);
}

export function canCompleteSession(actor: Actor, ctx: SessionAuthContext): boolean {
  return isSessionLive(ctx.status) && isSessionModerator(actor, ctx);
}

/**
 * Throw an emoji across the table.
 *
 * Anyone at the table, including observers - watching a vote and having an
 * opinion about it are not the same thing. Deliberately not administrators:
 * being able to administer the instance does not put you in the room, and a
 * reaction carries a name.
 *
 * Unlike voting and moderation this does not wait for the session to start.
 * People gather in the room before the first story - that wait is exactly
 * when a wave is worth something, and an emoji changes no state that a
 * DRAFT session is protecting.
 *
 * It does stop once the session is over. A reaction is delivered to whoever
 * is connected and to nobody else, so throwing one at a finished or abandoned
 * room is shouting into an empty room.
 */
export function canSendReaction(actor: Actor, ctx: SessionAuthContext): boolean {
  if (ctx.status === SessionStatus.COMPLETED || ctx.status === SessionStatus.CANCELLED) {
    return false;
  }
  return ctx.participantRole !== null || ctx.createdById === actor.id;
}

/**
 * Write the session's agreed estimates back to the tracker.
 *
 * The only moderator power with no liveness requirement, because this one
 * outlives the room: the push runs as the session closes, and a retry from
 * the summary page can come days later. Still the moderator's alone - a push
 * writes into Jira through their connection, under their name.
 */
export function canPushEstimates(actor: Actor, ctx: SessionAuthContext): boolean {
  return isSessionModerator(actor, ctx);
}

export function canDeleteSession(actor: Actor, ctx: SessionAuthContext): boolean {
  return isAdmin(actor) || ctx.createdById === actor.id;
}

export function canExportSession(actor: Actor, ctx: SessionAuthContext): boolean {
  return canViewSession(actor, ctx);
}

/** Promote/demote participants, e.g. handing the moderator role over. */
export function canManageParticipants(actor: Actor, ctx: SessionAuthContext): boolean {
  return isSessionModerator(actor, ctx);
}

// ---------------------------------------------------------------------------
// Teams
// ---------------------------------------------------------------------------

export function isTeamLead(actor: Actor, ctx: TeamAuthContext): boolean {
  return ctx.createdById === actor.id || ctx.membershipRole === TeamRole.LEAD;
}

export function canViewTeam(actor: Actor, ctx: TeamAuthContext): boolean {
  return isAdmin(actor) || ctx.membershipRole !== null || ctx.createdById === actor.id;
}

export function canUpdateTeam(actor: Actor, ctx: TeamAuthContext): boolean {
  return isAdmin(actor) || isTeamLead(actor, ctx);
}

export function canManageTeamMembers(actor: Actor, ctx: TeamAuthContext): boolean {
  return isAdmin(actor) || isTeamLead(actor, ctx);
}

export function canDeleteTeam(actor: Actor, ctx: TeamAuthContext): boolean {
  return isAdmin(actor) || ctx.createdById === actor.id;
}

// ---------------------------------------------------------------------------
// Integrations
// ---------------------------------------------------------------------------

export function canManageIntegration(actor: Actor, ctx: TeamAuthContext): boolean {
  return isAdmin(actor) || isTeamLead(actor, ctx);
}
