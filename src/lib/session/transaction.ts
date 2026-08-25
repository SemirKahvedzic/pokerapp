import { NotFoundError } from '../api/errors';
import { prisma, type PrismaTransaction } from '../db';

/**
 * Serialising mutations for one session.
 *
 * Planning poker is full of races that are easy to hit in a real meeting:
 * two moderators clicking "Reveal", someone voting in the instant the
 * moderator resets, "Next story" pressed twice. Rather than defending against
 * each one separately, every mutation takes a row lock on the session first,
 * so concurrent writes to the *same* session queue up and each one observes
 * the previous one's committed result.
 *
 * The cost is negligible: contention only exists between people in the same
 * meeting, and a planning session is a handful of clicks per minute.
 * Different sessions never block each other.
 *
 * The lock is released when the transaction commits or rolls back.
 */
export async function withSessionLock<T>(
  sessionId: string,
  fn: (tx: PrismaTransaction) => Promise<T>,
): Promise<T> {
  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "planning_sessions" WHERE "id" = ${sessionId} FOR UPDATE
    `;

    if (rows.length === 0) {
      throw new NotFoundError('This planning session could not be found.');
    }

    return fn(tx);
  });
}
