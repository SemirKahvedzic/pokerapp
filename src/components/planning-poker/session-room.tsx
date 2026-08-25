'use client';

import { Copy, LogOut, PanelRight, Play, Users } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import * as React from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Separator } from '@/components/ui/separator';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { toast } from '@/components/ui/toaster';
import { useSessionActions } from '@/hooks/use-session-actions';
import { useSessionStream } from '@/hooks/use-session-stream';
import { api } from '@/lib/api/client';
import type { SessionSnapshotDto } from '@/lib/session/dto';
import { ESTIMATION_PHASES } from '@/lib/session/state-machine';

import { AddStoryDialog } from './add-story-dialog';
import { ConnectionIndicator } from './connection-indicator';
import { ImportIssuesDialog } from './import-issues-dialog';
import { ConsensusPanel } from './consensus-panel';
import { ParticipantList } from './participant-list';
import { PokerTable } from './poker-table';
import { RevealPanel } from './reveal-panel';
import { SessionControls } from './session-controls';
import { SessionTimer } from './session-timer';
import { StoryCard } from './story-card';
import { StoryList } from './story-list';
import { VotePanel } from './vote-panel';

/**
 * The planning room.
 *
 * Navigation is stripped back to a single "leave" affordance: during a
 * meeting the only thing on screen should be the thing being estimated.
 */

export function SessionRoom({ sessionId }: { sessionId: string }) {
  const router = useRouter();
  const { snapshot, status, isLoading, error } = useSessionStream(sessionId);
  const actions = useSessionActions(sessionId);

  if (isLoading) return <RoomSkeleton />;

  if (error || !snapshot) {
    return (
      <div className="flex min-h-dvh items-center justify-center p-6">
        <EmptyState
          title="We could not open this session"
          description={
            error?.message ?? 'This planning session may have been deleted or finished.'
          }
          action={
            <Button asChild variant="outline">
              <Link href="/dashboard">Back to dashboard</Link>
            </Button>
          }
        />
      </div>
    );
  }

  const { session, viewer, currentStory, currentRound, phase, stories } = snapshot;

  const revealed =
    phase === ESTIMATION_PHASES.REVEALED || phase === ESTIMATION_PHASES.FINALIZED;

  const revealedValues = new Map<string, string>();
  if (revealed && currentRound?.votes) {
    for (const vote of currentRound.votes) {
      if (vote.user) revealedValues.set(vote.user.id, vote.value);
    }
  }

  const storyIndex = stories.findIndex((story) => story.id === currentStory?.id);

  const copyInvite = async () => {
    const url = `${window.location.origin}/join/${session.code}`;
    try {
      await navigator.clipboard.writeText(url);
      toast.success('Invite link copied', { description: url });
    } catch {
      // Clipboard access can be refused (insecure context, permissions);
      // showing the link is better than a silent failure.
      toast.info('Copy this invite link', { description: url });
    }
  };

  const leave = async () => {
    try {
      await api.post(`/api/sessions/${sessionId}/leave`);
    } finally {
      router.push('/dashboard');
    }
  };

  if (session.status === 'COMPLETED') {
    return (
      <div className="flex min-h-dvh items-center justify-center p-6">
        <EmptyState
          title="This session has finished"
          description="You can still review everything that was estimated."
          action={
            <Button asChild>
              <Link href={`/session/${session.code}/summary`}>View the summary</Link>
            </Button>
          }
        />
      </div>
    );
  }

  const sidebar = (
    <Tabs defaultValue="participants" className="flex h-full flex-col">
      <TabsList className="w-full">
        <TabsTrigger value="participants" className="flex-1">
          People
        </TabsTrigger>
        <TabsTrigger value="stories" className="flex-1">
          Stories · {stories.length}
        </TabsTrigger>
      </TabsList>

      <TabsContent value="participants" className="min-h-0 flex-1 overflow-y-auto">
        <ParticipantList
          participants={snapshot.participants}
          revealedValues={revealedValues}
          revealed={revealed}
          currentUserId={viewer.userId}
        />
      </TabsContent>

      <TabsContent value="stories" className="min-h-0 flex-1 space-y-3 overflow-y-auto">
        {/* This panel is the single home of story management. Putting an "add"
            control here *and* in the main area would show the same button
            twice on a desktop layout, where both are visible at once. */}
        {viewer.canManageStories ? (
          <div className="flex gap-2">
            <AddStoryDialog sessionId={sessionId} />
            <ImportIssuesDialog sessionId={sessionId} />
          </div>
        ) : null}
        <StoryList
          stories={stories}
          currentStoryId={currentStory?.id ?? null}
          canManage={viewer.canManageStories}
          onSelect={actions.selectStory}
          onReorder={actions.reorderStory}
          onDelete={actions.deleteStory}
          onDuplicate={actions.duplicateStory}
        />
      </TabsContent>
    </Tabs>
  );

  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <header className="sticky top-0 z-30 border-b border-border bg-background/90 backdrop-blur">
        <div className="mx-auto flex h-14 w-full max-w-7xl items-center gap-3 px-4">
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-sm font-semibold">{session.name}</h1>
            <p className="truncate text-xs text-muted-foreground">
              {session.team ? `${session.team.name} · ` : ''}
              {storyIndex >= 0
                ? `Story ${storyIndex + 1} of ${stories.length}`
                : `${stories.length} stories`}
            </p>
          </div>

          <SessionTimer
            timer={snapshot.timer}
            canControl={viewer.canModerate}
            pending={actions.pending}
            onAction={actions.setTimer}
          />

          <ConnectionIndicator status={status} />

          <Badge variant="outline" className="hidden font-mono sm:inline-flex">
            {session.code}
          </Badge>

          <Button
            variant="ghost"
            size="icon"
            onClick={copyInvite}
            aria-label="Copy invite link"
          >
            <Copy />
          </Button>

          <Sheet>
            <SheetTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="xl:hidden"
                aria-label="Show participants and stories"
              >
                <PanelRight />
              </Button>
            </SheetTrigger>
            <SheetContent side="right" className="w-80 p-5">
              <SheetHeader className="p-0 pb-4">
                <SheetTitle className="flex items-center gap-2">
                  <Users className="size-4" />
                  Session
                </SheetTitle>
              </SheetHeader>
              <div className="min-h-0 flex-1 overflow-y-auto">{sidebar}</div>
            </SheetContent>
          </Sheet>

          <Button
            variant="ghost"
            size="icon"
            onClick={() => void leave()}
            aria-label="Leave session"
          >
            <LogOut />
          </Button>
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-7xl flex-1 gap-6 px-4 py-6">
        <main className="min-w-0 flex-1 space-y-5">
          {session.status === 'DRAFT' ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning/30 bg-warning/10 p-4">
              <div>
                <p className="text-sm font-medium">This session has not started yet.</p>
                <p className="text-sm text-muted-foreground">
                  Add the stories you want to estimate, then start when the team is ready.
                </p>
              </div>
              {viewer.isModerator ? (
                <Button onClick={actions.start} loading={actions.pending}>
                  <Play />
                  Start session
                </Button>
              ) : null}
            </div>
          ) : null}

          {currentStory ? (
            <StoryCard
              story={currentStory}
              storyNumber={storyIndex + 1}
              totalStories={stories.length}
            />
          ) : (
            <EmptyState
              title="No story selected"
              description={
                viewer.canManageStories
                  ? 'Add or import stories in the Stories panel, then pick one to estimate.'
                  : 'The moderator has not picked a story yet.'
              }
            />
          )}

          {currentStory ? <PokerTable snapshot={snapshot} /> : null}

          {revealed && currentRound?.statistics ? (
            <RevealPanel
              statistics={currentRound.statistics}
              suggestedEstimate={currentRound.suggestedEstimate}
              snapshot={snapshot}
            />
          ) : null}

          {phase === ESTIMATION_PHASES.REVEALED && viewer.canModerate ? (
            <ConsensusPanel
              snapshot={snapshot}
              pending={actions.pending}
              onFinalize={actions.finalize}
              onRevote={actions.revote}
              onSkip={actions.skip}
            />
          ) : null}

          {phase === ESTIMATION_PHASES.FINALIZED ? (
            <FinalizedBanner
              snapshot={snapshot}
              onNext={() => actions.navigate('next')}
            />
          ) : null}

          {snapshot.roundHistory.length > 0 ? <RoundHistory snapshot={snapshot} /> : null}

          {currentStory ? (
            <div className="sticky bottom-0 -mx-4 border-t border-border bg-background/95 px-4 py-4 backdrop-blur">
              <VotePanel
                snapshot={snapshot}
                pending={actions.pending}
                onVote={actions.vote}
                onRetract={actions.retractVote}
              />

              {viewer.canModerate ? (
                <>
                  <Separator className="my-4" />
                  <SessionControls
                    snapshot={snapshot}
                    pending={actions.pending}
                    onReveal={actions.reveal}
                    onReset={actions.reset}
                    onRevote={actions.revote}
                    onSkip={actions.skip}
                    onNavigate={actions.navigate}
                    onComplete={actions.complete}
                  />
                </>
              ) : null}
            </div>
          ) : null}
        </main>

        <aside className="hidden w-80 shrink-0 xl:block">
          <div className="sticky top-20 max-h-[calc(100dvh-6rem)] overflow-hidden rounded-xl border border-border bg-surface p-4">
            {sidebar}
          </div>
        </aside>
      </div>
    </div>
  );
}

function FinalizedBanner({
  snapshot,
  onNext,
}: {
  snapshot: SessionSnapshotDto;
  onNext: () => void;
}) {
  const isLast =
    snapshot.stories.findIndex((story) => story.id === snapshot.currentStory?.id) ===
    snapshot.stories.length - 1;

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-success/30 bg-success/10 p-4">
      <p className="text-sm">
        <span className="font-medium">
          Estimated at {snapshot.currentStory?.finalEstimate}
        </span>
        {snapshot.currentStory?.finalizedBy
          ? ` by ${snapshot.currentStory.finalizedBy.name}`
          : ''}
      </p>
      {snapshot.viewer.canModerate && !isLast ? (
        <Button size="sm" onClick={onNext}>
          Next story
        </Button>
      ) : null}
    </div>
  );
}

function RoundHistory({ snapshot }: { snapshot: SessionSnapshotDto }) {
  return (
    <section className="rounded-xl border border-border bg-surface p-5">
      <h3 className="mb-3 text-sm font-semibold">Previous rounds</h3>
      <ul className="space-y-3">
        {snapshot.roundHistory.map((round) => (
          <li key={round.id} className="flex flex-wrap items-center gap-2 text-sm">
            <span className="w-16 shrink-0 text-xs text-muted-foreground">
              Round {round.roundNumber}
            </span>
            <span className="flex flex-wrap gap-1.5">
              {round.votes.map((vote, index) => (
                <span
                  key={`${round.id}-${index}`}
                  className="inline-flex size-6 items-center justify-center rounded bg-muted text-xs font-medium tabular"
                  title={vote.user?.name ?? 'Anonymous'}
                >
                  {vote.value}
                </span>
              ))}
            </span>
            {round.statistics ? (
              <span className="ml-auto text-xs text-muted-foreground tabular">
                avg {round.statistics.average ?? '–'} · median{' '}
                {round.statistics.median ?? '–'}
              </span>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

function RoomSkeleton() {
  return (
    <div className="min-h-dvh">
      <div className="h-14 border-b border-border" />
      <div className="mx-auto flex w-full max-w-7xl gap-6 px-4 py-6">
        <div className="min-w-0 flex-1 space-y-5">
          <Skeleton className="h-40 w-full rounded-xl" />
          <Skeleton className="h-56 w-full rounded-2xl" />
          <div className="flex flex-wrap gap-2">
            {Array.from({ length: 8 }).map((_, index) => (
              <Skeleton key={index} className="h-20 w-14 rounded-xl" />
            ))}
          </div>
        </div>
        <div className="hidden w-80 shrink-0 xl:block">
          <Skeleton className="h-96 w-full rounded-xl" />
        </div>
      </div>
    </div>
  );
}
