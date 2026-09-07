'use client';

import { Check, Repeat, SkipForward } from 'lucide-react';
import * as React from 'react';

import { Button } from '@/components/ui/button';
import { PokerCard } from '@/components/planning-poker/poker-card';
import type { SessionSnapshotDto } from '@/lib/session/dto';

/**
 * What the moderator does with a revealed round: agree a number, send it
 * back for another round, or park the story.
 *
 * The suggested card is pre-selected but never auto-applied while the session
 * is live - the estimate is the team's decision, and the tool should not race
 * the moderator to it. Closing the session is the exception: a story that was
 * revealed and then left behind takes this same suggestion, marked as
 * automatic, rather than finishing as if it had never been voted on.
 */

export interface ConsensusPanelProps {
  snapshot: SessionSnapshotDto;
  pending: boolean;
  onFinalize: (estimate: string) => void;
  onRevote: () => void;
  onSkip: () => void;
}

export function ConsensusPanel({
  snapshot,
  pending,
  onFinalize,
  onRevote,
  onSkip,
}: ConsensusPanelProps) {
  const suggested = snapshot.currentRound?.suggestedEstimate ?? null;
  const roundId = snapshot.currentRound?.id ?? null;

  const [choice, setChoice] = React.useState<string | null>(suggested);
  const [seenRoundId, setSeenRoundId] = React.useState(roundId);

  // Reset to the new suggestion when the round changes (e.g. after a
  // re-vote). Adjusting state during render is React's documented pattern for
  // this; an effect would render the stale choice first and then correct it.
  if (roundId !== seenRoundId) {
    setSeenRoundId(roundId);
    setChoice(suggested);
  }

  return (
    <section
      aria-label="Agree an estimate"
      className="animate-fade-in-up space-y-4 rounded-xl border border-primary/25 bg-primary-subtle/40 p-5"
    >
      <div>
        <h3 className="text-sm font-semibold">Final estimate</h3>
        <p className="mt-0.5 text-sm text-muted-foreground">
          {suggested
            ? 'Pick the number the team agreed on, or send it back for another round.'
            : 'The team did not land on a number. Discuss and re-vote, or skip for now.'}
        </p>
      </div>

      <div role="radiogroup" aria-label="Final estimate" className="flex flex-wrap gap-2">
        {snapshot.settings.scaleValues.map((value) => (
          <PokerCard
            key={value}
            value={value}
            size="sm"
            selected={choice === value}
            disabled={pending}
            onSelect={setChoice}
          />
        ))}
      </div>

      <div className="flex flex-wrap gap-2">
        <Button
          onClick={() => choice && onFinalize(choice)}
          disabled={!choice || pending}
          loading={pending}
        >
          <Check />
          {choice ? `Set estimate to ${choice}` : 'Choose a card'}
        </Button>

        <Button variant="outline" onClick={onRevote} disabled={pending}>
          <Repeat />
          Re-vote
        </Button>

        <Button variant="ghost" onClick={onSkip} disabled={pending}>
          <SkipForward />
          Skip story
        </Button>
      </div>
    </section>
  );
}
