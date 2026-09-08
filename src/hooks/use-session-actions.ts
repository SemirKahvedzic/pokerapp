'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import * as React from 'react';

import { toast } from '@/components/ui/toaster';
import { ApiError, api } from '@/lib/api/client';
import type { EstimatePushReport } from '@/lib/services/integration.service';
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

/**
 * Tell the moderator what the tracker did with the session's estimates.
 *
 * Silent when there was nothing to write: a session of hand-typed stories
 * should not end with a notification about Jira. Anything else is worth a
 * sentence, and a failure names the first few issues rather than a count -
 * "3 failed" sends someone hunting through eleven rows.
 */
function reportPush(report: EstimatePushReport): void {
  if (report.pushed === 0 && report.failed === 0) return;

  const wrote = `${report.pushed} estimate${report.pushed === 1 ? '' : 's'} written to the tracker`;

  if (report.failed === 0) {
    toast.success(wrote);
    return;
  }

  const names = report.stories
    .filter((story) => story.state === 'failed')
    .map((story) => story.issueKey)
    .filter((key): key is string => key !== null);

  toast.error(
    `${report.failed} of ${report.failed + report.pushed} could not be written`,
    {
      description: `${names.slice(0, 3).join(', ')}${names.length > 3 ? ` and ${names.length - 3} more` : ''}. Retry from the summary page.`,
    },
  );
}

export function useSessionActions(
  sessionId: string,
  options: { pushEstimatesOnComplete?: boolean } = {},
): SessionActions {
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
    complete: () =>
      run(async () => {
        const snapshot = await api.post(`${base}/complete`);

        /*
         * After the session is closed, never as part of closing it. The
         * tracker is a third party with its own timeouts: waiting on it here
         * would hold the room open, and letting it fail the request would
         * suggest the session had not finished when it had.
         */
        if (options.pushEstimatesOnComplete) {
          try {
            reportPush(await api.post<EstimatePushReport>(`${base}/push-estimates`));
          } catch (error) {
            const message =
              error instanceof ApiError
                ? error.message
                : 'The tracker could not be reached.';
            toast.error('The session finished, but the estimates were not written', {
              description: `${message} You can retry from the summary page.`,
            });
          }
        }

        return snapshot;
      }),
    start: () => run(() => api.post(`${base}/start`)),
    setTimer: (action) => run(() => api.post(`${base}/timer`, { action })),
    deleteStory: (storyId) => run(() => api.delete(`/api/stories/${storyId}`)),
    duplicateStory: (storyId) => run(() => api.post(`/api/stories/${storyId}/duplicate`)),
    reorderStory: (storyId, toIndex) =>
      run(() => api.post(`${base}/stories/reorder`, { storyId, toIndex })),
    pending: mutation.isPending,
  };
}
