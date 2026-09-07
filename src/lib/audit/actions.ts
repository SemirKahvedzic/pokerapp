/**
 * Audit action vocabulary.
 *
 * A closed TypeScript union rather than a database enum: audit vocabulary
 * grows often, and a migration per new action would encourage people to
 * reuse an ill-fitting one instead. The union still rules out typos at the
 * call site, which is the property that actually matters.
 */

export const AUDIT_ACTIONS = {
  USER_REGISTERED: 'user.registered',
  USER_UPDATED: 'user.updated',
  USER_DEACTIVATED: 'user.deactivated',
  USER_REACTIVATED: 'user.reactivated',
  USER_ROLE_CHANGED: 'user.role_changed',

  TEAM_CREATED: 'team.created',
  TEAM_UPDATED: 'team.updated',
  TEAM_DELETED: 'team.deleted',
  TEAM_MEMBER_ADDED: 'team.member_added',
  TEAM_MEMBER_REMOVED: 'team.member_removed',
  TEAM_MEMBER_ROLE_CHANGED: 'team.member_role_changed',
  TEAM_INVITE_CREATED: 'team.invite_created',
  TEAM_INVITE_ACCEPTED: 'team.invite_accepted',

  SESSION_CREATED: 'session.created',
  SESSION_UPDATED: 'session.updated',
  SESSION_STARTED: 'session.started',
  SESSION_JOINED: 'session.joined',
  SESSION_LEFT: 'session.left',
  SESSION_COMPLETED: 'session.completed',
  SESSION_CANCELLED: 'session.cancelled',
  SESSION_DELETED: 'session.deleted',
  SESSION_EXPORTED: 'session.exported',

  STORY_CREATED: 'story.created',
  STORY_UPDATED: 'story.updated',
  STORY_DELETED: 'story.deleted',
  STORY_REORDERED: 'story.reordered',
  STORY_SKIPPED: 'story.skipped',
  STORY_IMPORTED: 'story.imported',

  VOTE_SUBMITTED: 'vote.submitted',
  VOTE_RETRACTED: 'vote.retracted',
  VOTES_REVEALED: 'vote.revealed',
  VOTES_RESET: 'vote.reset',
  REVOTE_STARTED: 'vote.revote_started',
  ESTIMATE_FINALIZED: 'estimate.finalized',
  ESTIMATE_REOPENED: 'estimate.reopened',
  ESTIMATE_PUSHED: 'estimate.pushed_to_tracker',

  INTEGRATION_CONNECTED: 'integration.connected',
  INTEGRATION_UPDATED: 'integration.updated',
  INTEGRATION_DISCONNECTED: 'integration.disconnected',

  SETTING_UPDATED: 'setting.updated',
} as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[keyof typeof AUDIT_ACTIONS];

export const AUDIT_ENTITY_TYPES = {
  USER: 'user',
  TEAM: 'team',
  SESSION: 'session',
  STORY: 'story',
  VOTE_ROUND: 'vote_round',
  INTEGRATION: 'integration',
  SETTING: 'setting',
} as const;

export type AuditEntityType =
  (typeof AUDIT_ENTITY_TYPES)[keyof typeof AUDIT_ENTITY_TYPES];
