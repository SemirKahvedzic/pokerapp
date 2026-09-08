'use client';

import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';

import { api } from '@/lib/api/client';
import type { AnySessionEvent, Reaction } from '@/lib/realtime/events';
import { HEARTBEAT_INTERVAL_MS } from '@/lib/realtime/presence';
import { applyEvent } from '@/lib/session/apply-event';
import type { SessionSnapshotDto } from '@/lib/session/dto';
import { pileUp, type PiledReaction } from '@/lib/session/reaction-pile';

/**
 * The room's live connection.
 *
 * One hook owns the EventSource, the heartbeat and the cache. Components read
 * the snapshot and never touch the transport, which keeps the "is this value
 * allowed to be visible" question entirely on the server.
 *
 * Reconnect strategy: the server closes each stream before the platform's
 * timeout and the browser reopens it with `Last-Event-ID`, so the normal case
 * is a sub-second handoff with exact replay. Repeated failures - a real
 * outage rather than a scheduled handoff - escalate to a manual reopen with
 * exponential backoff, so a dead server is not hammered every 500 ms.
 */

export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'offline';

/** Consecutive failures before we stop trusting the browser's own retry. */
const FAILURES_BEFORE_BACKOFF = 3;
const MAX_BACKOFF_MS = 30_000;

/**
 * How long a reaction stays on screen.
 *
 * Reactions arrive on the stream but are not events: they carry no `seq`, are
 * never replayed, and hold no state worth keeping. So they live here in local
 * state with a timer, and `pileUp` keeps that state in order.
 *
 * The lifetime outlasts the animation rather than the other way round: the
 * emoji flies across the table, sits on the person it was aimed at for three
 * seconds and fades, and unmounting it any earlier would snatch it off the
 * screen mid-flight.
 */
const REACTION_LIFETIME_MS = 6000;

export function sessionQueryKey(sessionId: string): readonly unknown[] {
  return ['session', sessionId];
}

function readSnapshot(
  queryClient: QueryClient,
  sessionId: string,
): SessionSnapshotDto | undefined {
  return queryClient.getQueryData<SessionSnapshotDto>(sessionQueryKey(sessionId));
}

/** Re-exported under the name the room's components already use. */
export type LiveReaction = PiledReaction;

/**
 * Throwing one reaction, as the layouts see it.
 *
 * They are handed this rather than a session id: sending has to go through
 * the hook that owns the on-screen reactions, or the sender's own emoji could
 * not appear before the server had answered.
 */
export type SendReaction = (input: {
  emoji: string;
  toUserId: string | null;
}) => Promise<void>;

export interface UseSessionStreamResult {
  snapshot: SessionSnapshotDto | undefined;
  status: ConnectionStatus;
  isLoading: boolean;
  error: Error | null;
  refresh: () => Promise<void>;
  /** The reactions still on screen, oldest first. */
  reactions: readonly LiveReaction[];
  /**
   * Throw one. Resolves when the server has taken it; rejects if it would not,
   * having already taken the emoji back off the screen.
   */
  sendReaction: SendReaction;
}

export function useSessionStream(sessionId: string): UseSessionStreamResult {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<ConnectionStatus>('connecting');
  const [reactions, setReactions] = useState<readonly LiveReaction[]>([]);

  const query = useQuery({
    queryKey: sessionQueryKey(sessionId),
    queryFn: () => api.get<SessionSnapshotDto>(`/api/sessions/${sessionId}`),
    // The stream is the update mechanism; polling on top of it is waste.
    staleTime: Number.POSITIVE_INFINITY,
    refetchOnWindowFocus: false,
  });

  const lastSeqRef = useRef(0);
  const resyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);

  /*
   * Set on the way in as well as cleared on the way out. React runs effects
   * twice in development, and an effect that only cleared the flag left it
   * false for the rest of the room's life - after which no reaction ever
   * expired and the emoji piled up until the page was reloaded.
   */
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  /**
   * Put a reaction on screen, and take it off again when its time is up.
   *
   * Shared by the two ways one arrives: from the stream, and from this
   * browser the moment somebody clicks. The `id` is what makes that safe -
   * the sender's own reaction comes back over the stream a few hundred
   * milliseconds later, and matching on the id means it lands once rather
   * than twice.
   */
  const showReaction = useCallback((reaction: Reaction) => {
    setReactions((current) => pileUp(current, reaction));

    window.setTimeout(() => {
      if (!mountedRef.current) return;
      setReactions((current) => current.filter((entry) => entry.id !== reaction.id));
    }, REACTION_LIFETIME_MS);
  }, []);

  /**
   * Send a reaction, and show it here first.
   *
   * The round trip is a POST, a NOTIFY and a stream frame - a third of a
   * second on a local database and closer to a second over a pooled one in
   * another region. Waiting for it means the person who threw the emoji is
   * the last to see it, which reads as a laggy app rather than a thrown
   * emoji, so their own copy goes up immediately and the echo is discarded.
   *
   * The id is minted here for that reason: the server uses the one we send,
   * so the frame that comes back is recognisably the same reaction. A failed
   * send withdraws it, because an emoji nobody else can see is a lie.
   */
  const sendReaction = useCallback(
    async (input: { emoji: string; toUserId: string | null }) => {
      const id = crypto.randomUUID();
      const snapshot = readSnapshot(queryClient, sessionId);
      const me = snapshot?.viewer.userId;

      if (me) {
        showReaction({
          id,
          emoji: input.emoji,
          fromUserId: me,
          fromName:
            snapshot?.participants.find((entry) => entry.user.id === me)?.user.name ??
            'You',
          toUserId: input.toUserId,
          sentAt: new Date().toISOString(),
        });
      }

      try {
        await api.post(`/api/sessions/${sessionId}/reaction`, { ...input, id });
      } catch (error) {
        setReactions((current) => current.filter((entry) => entry.id !== id));
        throw error;
      }
    },
    [queryClient, sessionId, showReaction],
  );

  const refresh = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: sessionQueryKey(sessionId) });
  }, [queryClient, sessionId]);

  /**
   * Coalesce resyncs: a burst of structural events (eight people joining at
   * the start of a meeting) should cost one refetch, not eight.
   */
  const scheduleResync = useCallback(() => {
    if (resyncTimerRef.current !== null) return;
    resyncTimerRef.current = setTimeout(() => {
      resyncTimerRef.current = null;
      void refresh();
    }, 120);
  }, [refresh]);

  // Keep the cursor in step with whatever the cache currently holds, so a
  // manual reopen resumes from the right place.
  useEffect(() => {
    if (query.data && query.data.seq > lastSeqRef.current) {
      lastSeqRef.current = query.data.seq;
    }
  }, [query.data]);

  useEffect(() => {
    if (!sessionId) return;

    let source: EventSource | null = null;
    let reopenTimer: ReturnType<typeof setTimeout> | null = null;
    let failures = 0;
    let disposed = false;

    const handleEvent = (raw: MessageEvent<string>) => {
      failures = 0;
      setStatus('connected');

      let event: AnySessionEvent;
      try {
        event = JSON.parse(raw.data) as AnySessionEvent;
      } catch {
        // A frame we cannot read means our view may be behind.
        scheduleResync();
        return;
      }

      if (event.seq > lastSeqRef.current) lastSeqRef.current = event.seq;

      const current = readSnapshot(queryClient, sessionId);
      if (!current) {
        scheduleResync();
        return;
      }

      const result = applyEvent(current, event);
      if (result.kind === 'patched') {
        queryClient.setQueryData(sessionQueryKey(sessionId), result.snapshot);
      } else if (result.kind === 'resync') {
        scheduleResync();
      }
    };

    /*
     * Reaction frames deliberately carry no `id:`, so they never advance
     * `Last-Event-ID` and cannot be confused with events. They are also not
     * in NAMED_EVENTS, which is why they need a listener of their own rather
     * than falling into `handleEvent` - which would look for a `seq` that is
     * not there.
     */
    const handleReaction = (raw: MessageEvent<string>) => {
      let reaction: Reaction;
      try {
        reaction = JSON.parse(raw.data) as Reaction;
      } catch {
        // A reaction we cannot read is a reaction nobody misses.
        return;
      }

      showReaction(reaction);
    };

    const open = () => {
      if (disposed) return;

      source = new EventSource(
        `/api/sessions/${sessionId}/stream?since=${lastSeqRef.current}`,
      );

      source.onopen = () => {
        failures = 0;
        setStatus('connected');
      };

      // Every event type arrives as a named SSE event, so one generic
      // listener plus `onmessage` covers both named and default frames.
      source.onmessage = handleEvent;
      for (const type of NAMED_EVENTS) {
        source.addEventListener(type, handleEvent as EventListener);
      }
      source.addEventListener('reaction', handleReaction as EventListener);

      source.onerror = () => {
        if (disposed) return;
        failures += 1;

        // readyState CONNECTING means the browser is already retrying, which
        // is the expected path after a scheduled stream handoff.
        const browserIsRetrying = source?.readyState === EventSource.CONNECTING;

        if (browserIsRetrying && failures < FAILURES_BEFORE_BACKOFF) {
          setStatus('reconnecting');
          return;
        }

        setStatus(failures >= FAILURES_BEFORE_BACKOFF ? 'offline' : 'reconnecting');

        source?.close();
        source = null;

        const delay = Math.min(
          500 * 2 ** (failures - FAILURES_BEFORE_BACKOFF),
          MAX_BACKOFF_MS,
        );
        reopenTimer = setTimeout(
          () => {
            setStatus('reconnecting');
            open();
            // Events missed while we were away are replayed from the cursor,
            // but the snapshot may also have moved on structurally.
            scheduleResync();
          },
          Math.max(delay, 500),
        );
      };
    };

    open();

    return () => {
      disposed = true;
      if (reopenTimer) clearTimeout(reopenTimer);
      if (resyncTimerRef.current) clearTimeout(resyncTimerRef.current);
      source?.close();
    };
  }, [sessionId, queryClient, scheduleResync, showReaction]);

  // Presence heartbeat. Runs independently of the stream so that presence
  // stays accurate even while the stream is mid-reconnect.
  useEffect(() => {
    if (!sessionId) return;

    const beat = () => {
      void api.post(`/api/sessions/${sessionId}/heartbeat`).catch(() => {
        // Presence is best-effort; a failed beat just ages this participant.
      });
    };

    beat();
    const interval = setInterval(beat, HEARTBEAT_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [sessionId]);

  return {
    snapshot: query.data,
    status,
    isLoading: query.isLoading,
    error: query.error,
    refresh,
    reactions,
    sendReaction,
  };
}

/** SSE frames are dispatched by name, so each type needs a listener. */
const NAMED_EVENTS = [
  'USER_JOINED',
  'USER_LEFT',
  'PRESENCE_UPDATED',
  'VOTE_SUBMITTED',
  'VOTE_RETRACTED',
  'ALL_VOTED',
  'VOTES_REVEALED',
  'VOTES_RESET',
  'REVOTE_STARTED',
  'ESTIMATE_FINALIZED',
  'STORY_CHANGED',
  'STORY_CREATED',
  'STORY_UPDATED',
  'STORY_DELETED',
  'STORIES_REORDERED',
  'STORY_SKIPPED',
  'TIMER_UPDATED',
  'SETTINGS_UPDATED',
  'SESSION_STARTED',
  'SESSION_COMPLETED',
] as const;
