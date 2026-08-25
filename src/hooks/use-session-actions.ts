'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import * as React from 'react';

import { toast } from '@/components/ui/toaster';
import { ApiError, api } from '@/lib/api/client';
import type { SessionSnapshotDto } from '@/lib/session/dto';

import { sessionQueryKey } from './use-session-stream';

/**
 * Room mutations.
 *
 * Every moderator endpoint answers with the full snapshot, so the response is
 * written straight into the cache. That closes the window where a moderator
 * clicks "Reveal" and waits for their own SSE frame to come back.
 *
 * Failures surface as a toast carrying the server's own wording: a 409 here
 * usually means someone else got there first, and "These votes have already
 * been revealed" is more useful than a generic error.
 */

export interface SessionActions {
  vote: (value: string) => void;
  retractVote: () => void;
  reveal: () => void;
  reset: () => void;
  revote: () => void;
  finalize: (estimate: string) => void;
  skip: () => void;
  navigate: (direction: 'next' | 'previous') => void;
  selectStory: (storyId: string) => void;
  complete: () => void;
  start: () => void;
  setTimer: (action: 'start' | 'pause' | 'reset') => void;
  deleteStory: (storyId: string) => void;
  duplicateStory: (storyId: string) => void;
  reorderStory: (storyId: string, toIndex: number) => void;
  pending: boolean;
}

export function useSessionActions(sessionId: string): SessionActions {
  const queryClient = useQueryClient();

  const applySnapshot = React.useCallback(
    (snapshot: SessionSnapshotDto) => {
      queryClient.setQueryData(sessionQueryKey(sessionId), snapshot);
    },
    [queryClient, sessionId],
  );

  const invalidate = React.useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: sessionQueryKey(sessionId) });
  }, [queryClient, sessionId]);

  const onError = React.useCallback((error: unknown) => {
    const message =
      error instanceof ApiError
        ? error.message
        : 'Something went wrong. Please try again.';
    toast.error(message);
  }, []);

  const mutation = useMutation<
    SessionSnapshotDto | null,
    unknown,
    () => Promise<unknown>
  >({
    mutationFn: async (run) => (await run()) as SessionSnapshotDto | null,
    onSuccess: (snapshot) => {
      // Snapshot-returning endpoints update in place; the rest just refresh.
      if (snapshot && typeof snapshot === 'object' && 'session' in snapshot) {
        applySnapshot(snapshot);
      } else {
        invalidate();
      }
    },
    onError,
  });

  const run = React.useCallback(
    (fn: () => Promise<unknown>) => mutation.mutate(fn),
    [mutation],
  );

  const base = `/api/sessions/${sessionId}`;

  return {
    // Voting returns only a sequence number, so the SSE frame (or the
    // invalidate below) is what refreshes the table.
    vote: (value) => run(() => api.post(`${base}/vote`, { value })),
    retractVote: () => run(() => api.delete(`${base}/vote`)),
    reveal: () => run(() => api.post(`${base}/reveal`)),
    reset: () => run(() => api.post(`${base}/reset`)),
    revote: () => run(() => api.post(`${base}/revote`)),
    finalize: (estimate) => run(() => api.post(`${base}/finalize`, { estimate })),
    skip: () => run(() => api.post(`${base}/skip`)),
    navigate: (direction) => run(() => api.post(`${base}/story`, { direction })),
    selectStory: (storyId) => run(() => api.post(`${base}/story`, { storyId })),
    complete: () => run(() => api.post(`${base}/complete`)),
    start: () => run(() => api.post(`${base}/start`)),
    setTimer: (action) => run(() => api.post(`${base}/timer`, { action })),
    deleteStory: (storyId) => run(() => api.delete(`/api/stories/${storyId}`)),
    duplicateStory: (storyId) => run(() => api.post(`/api/stories/${storyId}/duplicate`)),
    reorderStory: (storyId, toIndex) =>
      run(() => api.post(`${base}/stories/reorder`, { storyId, toIndex })),
    pending: mutation.isPending,
  };
}
