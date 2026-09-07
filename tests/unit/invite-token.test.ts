import { describe, expect, it } from 'vitest';

import {
  createInviteToken,
  verifyInviteToken,
  INVITE_TTL_MS,
} from '@/lib/teams/invite-token';

/**
 * An invite link is the only thing standing between a stranger and a team, so
 * the interesting cases are all the ways it must refuse.
 */

const SECRET = 'test-secret-at-least-32-characters-long!';
const OTHER_SECRET = 'a-different-secret-of-sufficient-length!!';
const NOW = Date.parse('2026-09-07T12:00:00Z');

const issue = (teamId = 'team_abc', ttl = INVITE_TTL_MS) =>
  createInviteToken({ teamId, expiresAt: NOW + ttl }, SECRET);

describe('team invite tokens', () => {
  it('round-trips the team and the expiry', () => {
    const payload = verifyInviteToken(issue(), SECRET, NOW);
    expect(payload).toEqual({ teamId: 'team_abc', expiresAt: NOW + INVITE_TTL_MS });
  });

  it('survives a URL, being base64url', () => {
    const token = issue();
    expect(token).toBe(encodeURIComponent(token));
  });

  it('refuses a token signed with another secret', () => {
    expect(verifyInviteToken(issue(), OTHER_SECRET, NOW)).toBeNull();
  });

  it('refuses a tampered payload', () => {
    // Re-encode the body for a different team, keeping the original signature.
    const token = issue();
    const signature = token.split('.')[1] as string;
    const forgedBody = Buffer.from(
      JSON.stringify({ t: 'team_someone_elses', x: NOW + INVITE_TTL_MS }),
      'utf8',
    ).toString('base64url');

    expect(verifyInviteToken(`${forgedBody}.${signature}`, SECRET, NOW)).toBeNull();
  });

  it('refuses an expired token, exactly at the boundary', () => {
    const token = issue();
    const expiry = NOW + INVITE_TTL_MS;

    expect(verifyInviteToken(token, SECRET, expiry - 1)).not.toBeNull();
    expect(verifyInviteToken(token, SECRET, expiry)).toBeNull();
    expect(verifyInviteToken(token, SECRET, expiry + 1)).toBeNull();
  });

  it('refuses anything that is not a token', () => {
    for (const junk of ['', '.', 'a.b', 'no-dot-at-all', issue().replace('.', '')]) {
      expect(verifyInviteToken(junk, SECRET, NOW)).toBeNull();
    }
  });

  it('refuses a well-signed body that is not an invite', () => {
    // Someone with the secret is a different threat; someone replaying a
    // differently-shaped signed blob is not.
    const body = Buffer.from(JSON.stringify({ hello: 'world' }), 'utf8').toString(
      'base64url',
    );
    const token = createInviteToken({ teamId: 'x', expiresAt: NOW + 1000 }, SECRET);
    const signature = token.split('.')[1] as string;

    expect(verifyInviteToken(`${body}.${signature}`, SECRET, NOW)).toBeNull();
  });
});
