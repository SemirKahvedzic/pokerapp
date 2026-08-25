'use client';

import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';

import { api } from '@/lib/api/client';
import type { AnySessionEvent } from '@/lib/realtime/events';
import { HEARTBEAT_INTERVAL_MS } from '@/lib/realtime/presence';
import { applyEvent } from '@/lib/session/apply-event';
import type { SessionSnapshotDto } from '@/lib/session/dto';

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

export function sessionQueryKey(sessionId: string): readonly unknown[] {
  return ['session', sessionId];
}

function readSnapshot(
  queryClient: QueryClient,
  sessionId: string,
): SessionSnapshotDto | undefined {
  return queryClient.getQueryData<SessionSnapshotDto>(sessionQueryKey(sessionId));
}

export interface UseSessionStreamResult {
  snapshot: SessionSnapshotDto | undefined;
  status: ConnectionStatus;
  isLoading: boolean;
  error: Error | null;
  refresh: () => Promise<void>;
}

export function useSessionStream(sessionId: string): UseSessionStreamResult {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<ConnectionStatus>('connecting');

  const query = useQuery({
    queryKey: sessionQueryKey(sessionId),
    queryFn: () => api.get<SessionSnapshotDto>(`/api/sessions/${sessionId}`),
    // The stream is the update mechanism; polling on top of it is waste.
    staleTime: Number.POSITIVE_INFINITY,
    refetchOnWindowFocus: false,
  });

  const lastSeqRef = useRef(0);
  const resyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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
  }, [sessionId, queryClient, scheduleResync]);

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
