import { describe, expect, it } from 'vitest';

import { isPublicRoute } from '@/auth.config';

/**
 * Which URLs a signed-out visitor may reach.
 *
 * Both halves matter. A landing page that is meant for someone without an
 * account is useless behind a sign-in redirect - that is exactly what happened
 * to the team invite page, which shipped and answered 307 to everyone it was
 * written for. And a page that reads a session or a team must never be added
 * here by accident.
 */
describe('isPublicRoute', () => {
  it('lets a stranger reach the links we hand out', () => {
    expect(isPublicRoute('/join/ABC-123')).toBe(true);
    expect(isPublicRoute('/invite/eyJ0IjoiY21mIn0.abc123')).toBe(true);
    expect(isPublicRoute('/login')).toBe(true);
    expect(isPublicRoute('/register')).toBe(true);
    expect(isPublicRoute('/api/health')).toBe(true);
  });

  it('keeps the application itself behind sign-in', () => {
    for (const path of [
      '/teams',
      '/dashboard',
      '/sessions',
      '/history',
      '/settings',
      '/admin',
      '/session/ABC-123',
      '/api/teams',
      '/api/teams/invites/accept',
    ]) {
      expect(isPublicRoute(path)).toBe(false);
    }
  });

  it('lets a crawler fetch the files a crawler needs', () => {
    // A 307 to the login page here is an empty unfurl card in Slack and a
    // sitemap Search Console cannot read.
    expect(isPublicRoute('/robots.txt')).toBe(true);
    expect(isPublicRoute('/sitemap.xml')).toBe(true);
    expect(isPublicRoute('/opengraph-image')).toBe(true);
    expect(isPublicRoute('/icon')).toBe(true);
    expect(isPublicRoute('/apple-icon')).toBe(true);
  });

  it('does not treat a lookalike prefix as public', () => {
    // The guard is a prefix match, so anything that merely starts with the
    // same letters must not slip through.
    expect(isPublicRoute('/inviteers')).toBe(false);
    expect(isPublicRoute('/joinery')).toBe(false);
    expect(isPublicRoute('/iconography')).toBe(false);
    expect(isPublicRoute('/sitemap.xml.bak')).toBe(false);
  });
});
