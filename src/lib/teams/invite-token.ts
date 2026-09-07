import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Team invite links.
 *
 * The link carries the invitation instead of the database holding it: a team
 * id and an expiry, signed with the instance secret. Nothing is stored, so
 * there is no pending-invite table to list, and - the trade this makes - no
 * way to revoke one before it expires. The expiry is the whole of the control,
 * which is why it is short.
 *
 * What a valid token grants is deliberately small: membership of one team, as
 * a MEMBER, for whoever is signed in when it is accepted. It is not a login,
 * it does not identify a person, and it cannot make anyone a lead.
 *
 * The secret is passed in rather than read here, so these stay pure functions
 * that a test can exercise with a key of its own.
 */

/** Long enough to survive a weekend, short enough that a leaked link dies. */
export const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface InvitePayload {
  readonly teamId: string;
  /** Unix milliseconds. */
  readonly expiresAt: number;
}

/** Wire form is kept terse: the whole token ends up in a URL. */
interface WirePayload {
  t: string;
  x: number;
}

function signBody(body: string, secret: string): string {
  return createHmac('sha256', secret).update(body).digest('base64url');
}

function equalInConstantTime(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  // `timingSafeEqual` throws on a length mismatch, and the length of an HMAC
  // is not a secret, so this comparison is fine to make first.
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function createInviteToken(payload: InvitePayload, secret: string): string {
  const wire: WirePayload = { t: payload.teamId, x: payload.expiresAt };
  const body = Buffer.from(JSON.stringify(wire), 'utf8').toString('base64url');
  return `${body}.${signBody(body, secret)}`;
}

/**
 * The payload of a token that was signed with this secret and has not
 * expired. Anything else - tampered, truncated, forged, stale, or simply not
 * a token at all - is null. Callers get one answer and no detail, so a
 * probing caller learns nothing from which failure they hit.
 */
export function verifyInviteToken(
  token: string,
  secret: string,
  now: number = Date.now(),
): InvitePayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;

  const [body, signature] = parts as [string, string];
  if (body.length === 0 || signature.length === 0) return null;
  if (!equalInConstantTime(signature, signBody(body, secret))) return null;

  let wire: unknown;
  try {
    wire = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return null;
  }

  if (typeof wire !== 'object' || wire === null) return null;
  const { t: teamId, x: expiresAt } = wire as Partial<WirePayload>;

  if (typeof teamId !== 'string' || teamId.length === 0) return null;
  if (typeof expiresAt !== 'number' || !Number.isFinite(expiresAt)) return null;
  if (expiresAt <= now) return null;

  return { teamId, expiresAt };
}
