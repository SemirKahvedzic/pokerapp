import { describe, expect, it } from 'vitest';

import {
  GlobalRole,
  IntegrationProvider,
  IntegrationScope,
} from '@/generated/prisma/enums';
import { ForbiddenError } from '@/lib/api/errors';
import { prisma } from '@/lib/db';
import {
  listAllIntegrations,
  listIntegrations,
  searchTrackerIssues,
} from '@/lib/services/integration.service';

import { makeTeam, makeUser } from './factories';

/**
 * Whose tracker is whose.
 *
 * A colleague's Jira connection was appearing in an administrator's own
 * settings, under a Disconnect button and selectable in the import dialog -
 * which meant estimates could be pushed back into Jira under her name. Being
 * able to administer the instance is not the same as being her.
 *
 * The stored token is a placeholder here on purpose: every path these tests
 * take refuses or lists before anything decrypts it, so a test that needed a
 * real ciphertext would be a test reaching further than the code does.
 */

async function makeIntegration(
  ownerId: string,
  options: { name?: string; teamId?: string | null } = {},
): Promise<string> {
  const record = await prisma.integration.create({
    data: {
      provider: IntegrationProvider.JIRA,
      scope: options.teamId ? IntegrationScope.TEAM : IntegrationScope.ORGANIZATION,
      teamId: options.teamId ?? null,
      ownerId,
      name: options.name ?? 'Jira',
      baseUrl: 'https://example.atlassian.net',
      accountEmail: 'owner@example.com',
      encryptedToken: 'placeholder-never-decrypted',
    },
    select: { id: true },
  });
  return record.id;
}

describe('listIntegrations', () => {
  it('lists mine, and my teams', async () => {
    const me = await makeUser();
    const lead = await makeUser();
    const team = await makeTeam(lead, [me]);

    const mine = await makeIntegration(me.id, { name: 'My Jira' });
    const teams = await makeIntegration(lead.id, { name: 'Team Jira', teamId: team.id });

    const listed = await listIntegrations(me);

    expect(listed.map((entry) => entry.id).sort()).toEqual([mine, teams].sort());
  });

  it('does not list a colleague connection, not even to an admin', async () => {
    const margherita = await makeUser({ name: 'Margherita Turrin' });
    await makeIntegration(margherita.id, { name: 'Her Jira' });

    const admin = await makeUser({ globalRole: GlobalRole.ADMIN });

    expect(await listIntegrations(admin)).toEqual([]);
  });
});

describe('listAllIntegrations', () => {
  it('shows an admin every connection, attributed to its owner', async () => {
    const margherita = await makeUser({ name: 'Margherita Turrin' });
    await makeIntegration(margherita.id, { name: 'Her Jira' });
    const admin = await makeUser({ globalRole: GlobalRole.ADMIN });
    await makeIntegration(admin.id, { name: 'My Jira' });

    const all = await listAllIntegrations(admin);

    expect(all).toHaveLength(2);
    expect(all.find((entry) => entry.name === 'Her Jira')?.ownerName).toBe(
      'Margherita Turrin',
    );
    // Still nothing resembling a token, masked or otherwise.
    expect(JSON.stringify(all)).not.toContain('placeholder');
  });

  it('refuses anyone who is not an admin', async () => {
    const member = await makeUser();
    await makeIntegration(member.id);

    await expect(listAllIntegrations(member)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe('using someone else connection', () => {
  it('is refused, admin or not', async () => {
    const margherita = await makeUser({ name: 'Margherita Turrin' });
    const id = await makeIntegration(margherita.id);
    const admin = await makeUser({ globalRole: GlobalRole.ADMIN });

    // Refused before the token is decrypted or Jira is contacted, so this
    // makes no network call even though it looks like it would.
    await expect(searchTrackerIssues(admin, id, {})).rejects.toBeInstanceOf(
      ForbiddenError,
    );
  });

  it('is allowed for a team mate, because that is what a team connection is for', async () => {
    const lead = await makeUser();
    const mate = await makeUser();
    const team = await makeTeam(lead, [mate]);
    const id = await makeIntegration(lead.id, { teamId: team.id });

    // Gets past the permission check and fails later, at the tracker itself -
    // which is the assertion: not a ForbiddenError.
    await expect(searchTrackerIssues(mate, id, {})).rejects.not.toBeInstanceOf(
      ForbiddenError,
    );
  });
});
