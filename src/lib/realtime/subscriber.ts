import { Client } from 'pg';

import { directDatabaseUrl, env } from '../env';
import {
  isReactionNotification,
  isRealtimeNotification,
  REACTION_CHANNEL,
  REALTIME_CHANNEL,
  type Reaction,
} from './events';
import { inspectListenEndpoint, looksLikeTransactionPooler } from './pooler-detection';

/**
 * Waking SSE streams when something happens.
 *
 * ONE Postgres LISTEN connection per process, fanned out in-process to every
 * open stream. Opening a connection per stream would exhaust the database's
 * connection limit as soon as a handful of people opened a room.
 *
 * Consumers never receive data here - only a nudge that says "there may be
 * something new". The stream then reads the event rows itself, so a dropped
 * or duplicated notification can only affect latency, never correctness. That
 * property is what allows the poll fallback below to be a drop-in replacement
 * on hosts where a session-level connection is not available.
 *
 * REACTIONS ARE THE ONE EXCEPTION, and they prove the rule rather than break
 * it. A reaction has no row to go and read, so its notification carries the
 * payload and a lost notification loses the reaction. That is acceptable for
 * an emoji and would not be for a vote - which is why votes are events and
 * reactions are not. It also means reactions are unavailable in poll mode,
 * where there is no notification at all: `reactionsSupported()` reports that
 * rather than leaving a button that quietly does nothing.
 */

type WakeCallback = () => void;
type ReactionCallback = (reaction: Reaction) => void;

class RealtimeSubscriber {
  private client: Client | null = null;
  private connecting: Promise<void> | null = null;
  private readonly listeners = new Map<string, Set<WakeCallback>>();
  private readonly reactionListeners = new Map<string, Set<ReactionCallback>>();
  private reconnectDelayMs = 500;
  private closed = false;

  async subscribe(sessionId: string, onWake: WakeCallback): Promise<() => void> {
    let callbacks = this.listeners.get(sessionId);
    if (!callbacks) {
      callbacks = new Set();
      this.listeners.set(sessionId, callbacks);
    }
    callbacks.add(onWake);

    await this.ensureConnected();

    return () => {
      const current = this.listeners.get(sessionId);
      if (!current) return;
      current.delete(onWake);
      if (current.size === 0) this.listeners.delete(sessionId);
    };
  }

  async subscribeReactions(
    sessionId: string,
    onReaction: ReactionCallback,
  ): Promise<() => void> {
    let callbacks = this.reactionListeners.get(sessionId);
    if (!callbacks) {
      callbacks = new Set();
      this.reactionListeners.set(sessionId, callbacks);
    }
    callbacks.add(onReaction);

    await this.ensureConnected();

    return () => {
      const current = this.reactionListeners.get(sessionId);
      if (!current) return;
      current.delete(onReaction);
      if (current.size === 0) this.reactionListeners.delete(sessionId);
    };
  }

  private async ensureConnected(): Promise<void> {
    if (this.client !== null) return;
    if (this.connecting !== null) return this.connecting;

    this.connecting = this.connect().finally(() => {
      this.connecting = null;
    });
    return this.connecting;
  }

  private async connect(): Promise<void> {
    const client = new Client({
      connectionString: directDatabaseUrl(),
      application_name: 'roarington-poker-realtime',
    });

    client.on('notification', (message) => {
      if (!message.payload) return;

      let parsed: unknown;
      try {
        parsed = JSON.parse(message.payload);
      } catch {
        return;
      }

      if (message.channel === REALTIME_CHANNEL) {
        if (!isRealtimeNotification(parsed)) return;
        for (const callback of this.listeners.get(parsed.sessionId) ?? []) {
          callback();
        }
        return;
      }

      if (message.channel === REACTION_CHANNEL) {
        if (!isReactionNotification(parsed)) return;
        for (const callback of this.reactionListeners.get(parsed.sessionId) ?? []) {
          callback(parsed.reaction);
        }
      }
    });

    client.on('error', (error) => {
      console.error('Realtime LISTEN connection error', error);
      this.handleDisconnect();
    });

    client.on('end', () => {
      this.handleDisconnect();
    });

    await client.connect();
    await client.query(`LISTEN "${REALTIME_CHANNEL}"`);
    await client.query(`LISTEN "${REACTION_CHANNEL}"`);

    this.client = client;
    this.reconnectDelayMs = 500;
  }

  private handleDisconnect(): void {
    if (this.closed) return;
    if (this.client === null) return;

    this.client = null;

    // Wake every open stream: notifications may have been missed while the
    // connection was down, and each stream re-reads from its own cursor.
    // Reactions get no such treatment - anything sent while the connection
    // was down is simply gone, and nothing can reconstruct it.
    for (const callbacks of this.listeners.values()) {
      for (const callback of callbacks) callback();
    }

    if (this.listeners.size === 0 && this.reactionListeners.size === 0) return;

    const delay = this.reconnectDelayMs;
    this.reconnectDelayMs = Math.min(this.reconnectDelayMs * 2, 30_000);

    setTimeout(() => {
      if (this.closed || this.listeners.size === 0) return;
      void this.ensureConnected().catch((error: unknown) => {
        console.error('Realtime reconnect failed', error);
        this.handleDisconnect();
      });
    }, delay);
  }

  async close(): Promise<void> {
    this.closed = true;
    this.listeners.clear();
    this.reactionListeners.clear();
    const client = this.client;
    this.client = null;
    if (client) await client.end();
  }
}

// Cached across hot reloads for the same reason as the Prisma client.
const globalForRealtime = globalThis as unknown as {
  realtimeSubscriber: RealtimeSubscriber | undefined;
};

function subscriber(): RealtimeSubscriber {
  globalForRealtime.realtimeSubscriber ??= new RealtimeSubscriber();
  return globalForRealtime.realtimeSubscriber;
}

/**
 * A wake source for one session.
 *
 * `wait` resolves when there might be new events, or when the timeout expires
 * - whichever comes first. The timeout is not just a heartbeat: it guarantees
 * the stream makes progress even if a notification is lost, which is what
 * makes the notify and poll modes behave identically from the caller's side.
 */
export interface WakeSource {
  wait(timeoutMs: number): Promise<void>;
  close(): Promise<void>;
}

/**
 * The mode actually in use, which is not always the mode configured.
 *
 * `notify` on a transaction-mode pooler accepts LISTEN and delivers nothing,
 * so we detect that and downgrade rather than appear to work. Reported by
 * /api/health so the effective behaviour is visible after a deploy.
 */
export function effectiveRealtimeMode(): 'notify' | 'poll' {
  if (env().REALTIME_MODE === 'poll') return 'poll';
  return looksLikeTransactionPooler(directDatabaseUrl()) ? 'poll' : 'notify';
}

/** Logged once per process rather than on every stream that opens. */
let pooledWarningLogged = false;

export async function createWakeSource(sessionId: string): Promise<WakeSource> {
  if (env().REALTIME_MODE === 'poll') {
    return createPollingWakeSource();
  }

  // Refuse to LISTEN on an endpoint that will silently swallow it. Falling
  // back to polling keeps the room working - a second of latency - instead of
  // leaving it looking connected while nothing is ever delivered.
  const verdict = inspectListenEndpoint(directDatabaseUrl());
  if (verdict.pooled) {
    if (!pooledWarningLogged) {
      pooledWarningLogged = true;
      console.error(
        'REALTIME: DIRECT_DATABASE_URL points at a transaction-mode pooler - ' +
          `${verdict.reason}\n` +
          'LISTEN/NOTIFY cannot work through it, so realtime has fallen back ' +
          'to polling. Set DIRECT_DATABASE_URL to the direct endpoint to ' +
          'restore push updates.',
      );
    }
    return createPollingWakeSource();
  }

  let resolveWait: (() => void) | null = null;
  let pending = false;

  const unsubscribe = await subscriber().subscribe(sessionId, () => {
    if (resolveWait) {
      const resolve = resolveWait;
      resolveWait = null;
      resolve();
    } else {
      // Woken between waits: remember it so the next wait returns at once.
      pending = true;
    }
  });

  return {
    wait: (timeoutMs) =>
      new Promise<void>((resolve) => {
        if (pending) {
          pending = false;
          resolve();
          return;
        }

        const timer = setTimeout(() => {
          resolveWait = null;
          resolve();
        }, timeoutMs);

        resolveWait = () => {
          clearTimeout(timer);
          resolve();
        };
      }),
    close: async () => {
      unsubscribe();
    },
  };
}

/**
 * Whether this deployment can deliver reactions at all.
 *
 * They ride the notification itself, so they need a real LISTEN connection.
 * Reported to the client so the tray is absent rather than broken where the
 * answer is no.
 */
export function reactionsSupported(): boolean {
  return effectiveRealtimeMode() === 'notify';
}

/**
 * A reaction source for one session, or nothing at all in poll mode.
 *
 * Returns a no-op unsubscribe when reactions cannot be delivered, so callers
 * do not have to branch on the mode themselves.
 */
export async function subscribeToReactions(
  sessionId: string,
  onReaction: (reaction: Reaction) => void,
): Promise<() => void> {
  if (!reactionsSupported()) return () => {};
  return subscriber().subscribeReactions(sessionId, onReaction);
}

/** Fallback for hosts that cannot hold a session-level connection. */
function createPollingWakeSource(): WakeSource {
  const pollMs = env().REALTIME_POLL_MS;
  return {
    wait: (timeoutMs) =>
      new Promise<void>((resolve) => {
        setTimeout(resolve, Math.min(pollMs, timeoutMs));
      }),
    close: async () => {
      /* nothing to release */
    },
  };
}
