import { prisma } from '../db';
import { env } from '../env';
import type { AnySessionEvent, Reaction } from './events';
import { createWakeSource, subscribeToReactions } from './subscriber';

/**
 * The SSE endpoint.
 *
 * Design constraints this has to satisfy at once:
 *
 *  - A serverless platform will kill a long-lived response. So the stream
 *    closes itself politely before the platform's limit and tells the client
 *    how soon to come back.
 *  - A client must be able to resume without losing anything. So every frame
 *    carries its `seq` as the SSE id, the browser sends it back as
 *    `Last-Event-ID`, and the stream replays strictly from there.
 *  - A dropped notification must not strand anyone. So the loop wakes on a
 *    timer as well as on NOTIFY, and always re-reads by cursor rather than
 *    trusting the notification's contents.
 *
 * Together these mean the worst case for a lost wake-up is added latency,
 * never a missed event.
 */

const MAX_EVENTS_PER_READ = 500;

function frame(event: AnySessionEvent): string {
  return [
    `id: ${event.seq}`,
    `event: ${event.type}`,
    `data: ${JSON.stringify(event)}`,
    '',
    '',
  ].join('\n');
}

/**
 * A reaction frame, deliberately without an `id:`.
 *
 * The id is what the browser sends back as `Last-Event-ID`, so giving a
 * reaction one would move the client's cursor past events it has not seen -
 * and reactions have no sequence to move it to in the first place. Without an
 * id the frame is delivered and forgotten, which is what a reaction is.
 */
function reactionFrame(reaction: Reaction): string {
  return ['event: reaction', `data: ${JSON.stringify(reaction)}`, '', ''].join('\n');
}

async function readEventsSince(
  sessionId: string,
  cursor: number,
): Promise<AnySessionEvent[]> {
  const rows = await prisma.sessionEvent.findMany({
    where: { sessionId, seq: { gt: cursor } },
    orderBy: { seq: 'asc' },
    take: MAX_EVENTS_PER_READ,
    select: {
      seq: true,
      type: true,
      actorId: true,
      createdAt: true,
      payload: true,
    },
  });

  return rows.map(
    (row) =>
      ({
        seq: row.seq,
        type: row.type,
        actorId: row.actorId,
        createdAt: row.createdAt.toISOString(),
        payload: row.payload,
      }) as AnySessionEvent,
  );
}

export interface SessionStreamOptions {
  readonly sessionId: string;
  /** Resume point. Events with a higher seq are replayed immediately. */
  readonly since: number;
  readonly signal: AbortSignal;
}

export async function createSessionEventStream(
  options: SessionStreamOptions,
): Promise<Response> {
  const { sessionId, signal } = options;
  const config = env();
  const encoder = new TextEncoder();

  const wake = await createWakeSource(sessionId);
  const startedAt = Date.now();
  let cursor = options.since;
  let unsubscribeReactions: (() => void) | null = null;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;

      const send = (chunk: string): boolean => {
        if (closed) return false;
        try {
          controller.enqueue(encoder.encode(chunk));
          return true;
        } catch {
          // The client went away between our check and the write.
          closed = true;
          return false;
        }
      };

      const shutdown = async () => {
        if (closed) return;
        closed = true;
        unsubscribeReactions?.();
        await wake.close();
        try {
          controller.close();
        } catch {
          /* already closed by the runtime */
        }
      };

      signal.addEventListener('abort', () => void shutdown(), { once: true });

      // Tell the browser how long to wait before reconnecting, and open the
      // stream with a comment so proxies commit to the response immediately.
      send(`retry: 2000\n\n`);
      send(`: connected at seq ${cursor}\n\n`);

      /*
       * Reactions are pushed the instant they arrive rather than being picked
       * up by the loop below: there is nothing in the database for the loop to
       * find, and an emoji that turns up two seconds after the laugh is not
       * worth sending. A no-op in poll mode.
       */
      unsubscribeReactions = await subscribeToReactions(sessionId, (reaction) => {
        send(reactionFrame(reaction));
      });

      try {
        while (!closed && !signal.aborted) {
          const events = await readEventsSince(sessionId, cursor);

          for (const event of events) {
            if (!send(frame(event))) break;
            cursor = event.seq;
          }

          if (closed || signal.aborted) break;

          // Close before the platform does, so the client reconnects on a
          // clean boundary instead of seeing a truncated response.
          if (Date.now() - startedAt >= config.REALTIME_STREAM_MAX_MS) {
            send(`: reconnect\n\n`);
            break;
          }

          // A full page of events probably means more are waiting; go round
          // again rather than sleeping.
          if (events.length === MAX_EVENTS_PER_READ) continue;

          await wake.wait(config.REALTIME_HEARTBEAT_MS);
          // Keeps intermediaries from treating the idle stream as dead.
          send(`: heartbeat\n\n`);
        }
      } catch (error) {
        console.error('Session stream failed', error);
      } finally {
        await shutdown();
      }
    },

    async cancel() {
      await wake.close();
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      // Nginx buffers proxied responses by default, which would hold every
      // frame back until the stream ended.
      'X-Accel-Buffering': 'no',
    },
  });
}

/**
 * Where to resume from.
 *
 * `Last-Event-ID` is set automatically by EventSource on reconnect; the
 * `since` query parameter is the explicit form used on first connect.
 */
export function resolveCursor(
  lastEventIdHeader: string | null,
  sinceParam: number | undefined,
): number {
  const fromHeader = lastEventIdHeader
    ? Number.parseInt(lastEventIdHeader, 10)
    : Number.NaN;
  if (Number.isFinite(fromHeader) && fromHeader >= 0) return fromHeader;
  return sinceParam ?? 0;
}
