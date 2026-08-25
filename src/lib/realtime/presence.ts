import type { PresenceStatus } from '../session/dto';

/**
 * Presence is derived from the age of a participant's last heartbeat rather
 * than from a held socket, so it behaves identically on a long-lived
 * connection and on a serverless host that recycles streams every minute.
 */

/** How often the client posts a heartbeat while the room is open. */
export const HEARTBEAT_INTERVAL_MS = 10_000;

/** Two missed heartbeats: still counted as present. */
export const ONLINE_THRESHOLD_MS = 25_000;

/** Beyond this the participant is treated as gone rather than struggling. */
export const RECONNECTING_THRESHOLD_MS = 60_000;

export function derivePresence(lastSeenAt: Date, now: Date = new Date()): PresenceStatus {
  const age = now.getTime() - lastSeenAt.getTime();
  if (age <= ONLINE_THRESHOLD_MS) return 'online';
  if (age <= RECONNECTING_THRESHOLD_MS) return 'reconnecting';
  return 'offline';
}

/**
 * Whether a participant still counts towards "everyone has voted".
 *
 * Someone who closed their laptop must not be able to block the reveal
 * forever, so offline voters are excluded from the eligible count.
 */
export function countsAsPresent(lastSeenAt: Date, now: Date = new Date()): boolean {
  return derivePresence(lastSeenAt, now) !== 'offline';
}
