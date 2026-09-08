import type { SessionEventType } from '@/generated/prisma/enums';
import type { Prisma } from '@/generated/prisma/client';

import { NotFoundError } from '../api/errors';
import type { PrismaTransaction } from '../db';
import {
  REACTION_CHANNEL,
  REALTIME_CHANNEL,
  type Reaction,
  type SessionEventPayloads,
} from './events';

/**
 * Appending to the session event log.
 *
 * Three things happen atomically, inside the caller's transaction:
 *
 *   1. A sequence number is allocated with
 *      `UPDATE ... SET eventSeq = eventSeq + 1 ... RETURNING eventSeq`.
 *      That statement takes a row lock on the session, so concurrent
 *      mutations of the *same* session queue up behind each other. Two
 *      consequences fall out of this, and both are load-bearing:
 *
 *        - sequence numbers are gap-free and their order matches commit
 *          order, which is what lets an SSE client resume from a cursor and
 *          trust that it missed nothing;
 *        - two moderators clicking "Reveal" at the same instant are
 *          serialised, so the second one observes the first one's result
 *          rather than racing it.
 *
 *   2. The event row is written.
 *
 *   3. `pg_notify` fires. Postgres holds notifications until commit, so
 *      listeners are never woken for a transaction that later rolls back.
 *
 * The notification payload is only `{sessionId, seq}` - a pointer, not the
 * data. That sidesteps the 8000-byte NOTIFY limit entirely and means a
 * listener always reads the authoritative row rather than a copy.
 */

/**
 * Send a reaction, which is not an event.
 *
 * No sequence number, no row, no transaction: the notification *is* the
 * delivery. Anyone listening right now sees it and nobody else ever will,
 * which is the whole idea - see the note beside `REACTION_CHANNEL`.
 *
 * Deliberately outside `appendSessionEvent`: putting a reaction in the event
 * log would give it a seq, and a seq means replay, and replay means somebody
 * reconnecting gets a burst of emoji from ten minutes ago.
 */
export async function publishReaction(
  db: PrismaTransaction,
  input: { sessionId: string; reaction: Reaction },
): Promise<void> {
  await db.$executeRaw`
    SELECT pg_notify(
      ${REACTION_CHANNEL},
      ${JSON.stringify(input)}
    )
  `;
}

export interface AppendEventInput<T extends SessionEventType> {
  readonly sessionId: string;
  readonly type: T;
  readonly actorId: string | null;
  readonly payload: SessionEventPayloads[T];
}

export async function appendSessionEvent<T extends SessionEventType>(
  tx: PrismaTransaction,
  input: AppendEventInput<T>,
): Promise<number> {
  const rows = await tx.$queryRaw<Array<{ eventSeq: number }>>`
    UPDATE "planning_sessions"
       SET "eventSeq" = "eventSeq" + 1
     WHERE "id" = ${input.sessionId}
    RETURNING "eventSeq"
  `;

  const seq = rows[0]?.eventSeq;
  if (seq === undefined) {
    throw new NotFoundError('This planning session could not be found.');
  }

  await tx.sessionEvent.create({
    data: {
      sessionId: input.sessionId,
      seq,
      type: input.type,
      actorId: input.actorId,
      // Payload types are plain JSON-shaped objects; Prisma's InputJsonValue
      // cannot express that structurally, so this is the one cast we accept.
      payload: input.payload as unknown as Prisma.InputJsonValue,
    },
  });

  await tx.$executeRaw`
    SELECT pg_notify(
      ${REALTIME_CHANNEL},
      ${JSON.stringify({ sessionId: input.sessionId, seq })}
    )
  `;

  return seq;
}
