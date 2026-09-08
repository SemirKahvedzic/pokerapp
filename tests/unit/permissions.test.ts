import { describe, expect, it } from 'vitest';

import {
  GlobalRole,
  ParticipantRole,
  SessionStatus,
  TeamRole,
} from '@/generated/prisma/enums';
import {
  canCompleteSession,
  canCreateSession,
  canCreateTeam,
  canDeleteSession,
  canDeleteTeam,
  canManageStories,
  canManageTeamMembers,
  canModerateSession,
  canSendReaction,
  canUpdateTeam,
  canViewSession,
  canViewTeam,
  canVote,
  isAdmin,
  isSessionModerator,
  type Actor,
  type SessionAuthContext,
  type TeamAuthContext,
} from '@/lib/auth/permissions';

const moderator: Actor = { id: 'mod', globalRole: GlobalRole.MEMBER, isGuest: false };
const developer: Actor = { id: 'dev', globalRole: GlobalRole.MEMBER, isGuest: false };
const observer: Actor = { id: 'obs', globalRole: GlobalRole.MEMBER, isGuest: false };
const guest: Actor = { id: 'guest', globalRole: GlobalRole.MEMBER, isGuest: true };
const admin: Actor = { id: 'admin', globalRole: GlobalRole.ADMIN, isGuest: false };
const outsider: Actor = { id: 'nobody', globalRole: GlobalRole.MEMBER, isGuest: false };

function session(overrides: Partial<SessionAuthContext> = {}): SessionAuthContext {
  return {
    createdById: moderator.id,
    status: SessionStatus.ACTIVE,
    allowObservers: true,
    participantRole: null,
    ...overrides,
  };
}

describe('global capabilities', () => {
  it('recognises admins', () => {
    expect(isAdmin(admin)).toBe(true);
    expect(isAdmin(developer)).toBe(false);
  });

  it('does not let guests own anything', () => {
    // A guest exists only for the session they joined.
    expect(canCreateSession(guest)).toBe(false);
    expect(canCreateTeam(guest)).toBe(false);
    expect(canCreateSession(developer)).toBe(true);
    expect(canCreateTeam(developer)).toBe(true);
  });
});

describe('moderator identification', () => {
  it('treats the creator as a moderator', () => {
    expect(isSessionModerator(moderator, session())).toBe(true);
  });

  it('treats a promoted participant as a moderator', () => {
    expect(
      isSessionModerator(
        developer,
        session({ participantRole: ParticipantRole.MODERATOR }),
      ),
    ).toBe(true);
  });

  it('does not treat an ordinary voter as a moderator', () => {
    expect(
      isSessionModerator(developer, session({ participantRole: ParticipantRole.VOTER })),
    ).toBe(false);
  });

  it('does not hand moderation to an application admin who is not in the room', () => {
    // Admins administer the product; they do not get to reveal votes in a
    // meeting they were never invited to.
    expect(isSessionModerator(admin, session())).toBe(false);
    expect(canModerateSession(admin, session())).toBe(false);
  });
});

describe('viewing a session', () => {
  it('is allowed for participants, the creator and admins', () => {
    expect(
      canViewSession(developer, session({ participantRole: ParticipantRole.VOTER })),
    ).toBe(true);
    expect(canViewSession(moderator, session())).toBe(true);
    expect(canViewSession(admin, session())).toBe(true);
  });

  it('is refused for someone who never joined', () => {
    expect(canViewSession(outsider, session())).toBe(false);
  });
});

describe('voting', () => {
  it('is allowed for voters and moderators', () => {
    expect(canVote(developer, session({ participantRole: ParticipantRole.VOTER }))).toBe(
      true,
    );
    expect(
      canVote(moderator, session({ participantRole: ParticipantRole.MODERATOR })),
    ).toBe(true);
  });

  it('is refused for observers', () => {
    expect(
      canVote(observer, session({ participantRole: ParticipantRole.OBSERVER })),
    ).toBe(false);
  });

  it('is refused for someone who has not joined', () => {
    expect(canVote(outsider, session())).toBe(false);
  });

  it('is allowed for a guest who joined as a voter', () => {
    expect(canVote(guest, session({ participantRole: ParticipantRole.VOTER }))).toBe(
      true,
    );
  });

  it('is refused once the session is no longer live', () => {
    for (const status of [
      SessionStatus.DRAFT,
      SessionStatus.COMPLETED,
      SessionStatus.CANCELLED,
    ]) {
      expect(
        canVote(developer, session({ status, participantRole: ParticipantRole.VOTER })),
      ).toBe(false);
    }
  });

  it('is still allowed while the session is paused only if it is live', () => {
    expect(
      canVote(
        developer,
        session({ status: SessionStatus.PAUSED, participantRole: ParticipantRole.VOTER }),
      ),
    ).toBe(true);
  });
});

describe('moderation controls', () => {
  it('are refused to ordinary developers', () => {
    const ctx = session({ participantRole: ParticipantRole.VOTER });
    expect(canModerateSession(developer, ctx)).toBe(false);
    expect(canManageStories(developer, ctx)).toBe(false);
    expect(canCompleteSession(developer, ctx)).toBe(false);
  });

  it('are granted to the moderator', () => {
    const ctx = session({ participantRole: ParticipantRole.MODERATOR });
    expect(canModerateSession(moderator, ctx)).toBe(true);
    expect(canManageStories(moderator, ctx)).toBe(true);
    expect(canCompleteSession(moderator, ctx)).toBe(true);
  });

  it('are refused once the session is completed', () => {
    // A finished session is a historical record and must not change.
    const ctx = session({ status: SessionStatus.COMPLETED });
    expect(canModerateSession(moderator, ctx)).toBe(false);
    expect(canManageStories(moderator, ctx)).toBe(false);
  });
});

describe('reactions', () => {
  it('are open to everyone in the room, observers included', () => {
    // Watching a vote and having an opinion about it are not the same thing.
    expect(
      canSendReaction(developer, session({ participantRole: ParticipantRole.VOTER })),
    ).toBe(true);
    expect(
      canSendReaction(observer, session({ participantRole: ParticipantRole.OBSERVER })),
    ).toBe(true);
    expect(canSendReaction(moderator, session())).toBe(true);
  });

  it('do not wait for the session to start', () => {
    // People gather in the room before the first story, and that wait is
    // exactly when a wave is worth something. Unlike a vote, an emoji
    // changes nothing a DRAFT session is protecting.
    const draft = session({
      status: SessionStatus.DRAFT,
      participantRole: ParticipantRole.VOTER,
    });
    expect(canSendReaction(developer, draft)).toBe(true);
    expect(canVote(developer, draft)).toBe(false);
  });

  it('stop once the session is over', () => {
    // Nothing streams to a finished or abandoned room, so a reaction thrown
    // at one reaches nobody at all.
    for (const status of [SessionStatus.COMPLETED, SessionStatus.CANCELLED]) {
      const ctx = session({ status, participantRole: ParticipantRole.VOTER });
      expect(canSendReaction(developer, ctx)).toBe(false);
    }
  });

  it('are refused to an administrator who is not in the room', () => {
    // Administering the instance does not put you at the table, and a
    // reaction carries a name.
    expect(canSendReaction(admin, session())).toBe(false);
    expect(canSendReaction(outsider, session())).toBe(false);
  });
});

describe('deleting a session', () => {
  it('is allowed for the creator and for admins', () => {
    expect(canDeleteSession(moderator, session())).toBe(true);
    expect(canDeleteSession(admin, session())).toBe(true);
  });

  it('is refused for a participant who did not create it', () => {
    expect(
      canDeleteSession(
        developer,
        session({ participantRole: ParticipantRole.MODERATOR }),
      ),
    ).toBe(false);
  });
});

describe('teams', () => {
  const lead: Actor = { id: 'lead', globalRole: GlobalRole.MEMBER, isGuest: false };

  function team(overrides: Partial<TeamAuthContext> = {}): TeamAuthContext {
    return { createdById: lead.id, membershipRole: null, ...overrides };
  }

  it('lets members view but not edit', () => {
    const ctx = team({ membershipRole: TeamRole.MEMBER });
    expect(canViewTeam(developer, ctx)).toBe(true);
    expect(canUpdateTeam(developer, ctx)).toBe(false);
    expect(canManageTeamMembers(developer, ctx)).toBe(false);
  });

  it('lets leads edit and manage members', () => {
    const ctx = team({ membershipRole: TeamRole.LEAD });
    expect(canUpdateTeam(developer, ctx)).toBe(true);
    expect(canManageTeamMembers(developer, ctx)).toBe(true);
  });

  it('hides teams from non-members', () => {
    expect(canViewTeam(outsider, team())).toBe(false);
  });

  it('lets admins view and manage every team', () => {
    expect(canViewTeam(admin, team())).toBe(true);
    expect(canUpdateTeam(admin, team())).toBe(true);
    expect(canDeleteTeam(admin, team())).toBe(true);
  });

  it('only lets the creator or an admin delete a team', () => {
    expect(canDeleteTeam(lead, team())).toBe(true);
    expect(canDeleteTeam(developer, team({ membershipRole: TeamRole.LEAD }))).toBe(false);
    expect(canDeleteTeam(developer, team({ membershipRole: TeamRole.MEMBER }))).toBe(
      false,
    );
  });

  it('still deletes a team nobody is left in', () => {
    // No members means no lead, so there is nobody to promote and ask. The
    // creator can still clear it away - and can still see it, or the right
    // would be unreachable.
    const emptied = team({ membershipRole: null });
    expect(canViewTeam(lead, emptied)).toBe(true);
    expect(canDeleteTeam(lead, emptied)).toBe(true);

    // And when the creator's account is gone too, an admin is all that is
    // left to clean up after it.
    const orphaned = team({ createdById: null, membershipRole: null });
    expect(canDeleteTeam(admin, orphaned)).toBe(true);
    expect(canDeleteTeam(developer, orphaned)).toBe(false);
  });
});
