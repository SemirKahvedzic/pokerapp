'use client';

import { ChevronDown, ChevronUp, ExternalLink, Tag, User } from 'lucide-react';
import * as React from 'react';

import { Badge } from '@/components/ui/badge';
import { UserAvatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { truncateAtWord } from '@/lib/format';
import type { StoryDto } from '@/lib/session/dto';
import { cn } from '@/lib/utils';

/**
 * The story under estimation.
 *
 * Structured like a tracker issue even when nothing is connected, so a
 * pasted-in backlog still reads as real work rather than a bare line of text.
 */

const PRIORITY_STYLES = {
  LOWEST: { label: 'Lowest', variant: 'muted' },
  LOW: { label: 'Low', variant: 'muted' },
  MEDIUM: { label: 'Medium', variant: 'info' },
  HIGH: { label: 'High', variant: 'warning' },
  HIGHEST: { label: 'Highest', variant: 'destructive' },
} as const;

/**
 * How much of a description the room shows before it has to be asked for.
 *
 * An imported tracker issue can carry pages of acceptance criteria, and a
 * story that long pushes the deck - the thing everyone is waiting to use -
 * off the bottom of the screen.
 */
const DESCRIPTION_PREVIEW_CHARS = 1000;

/**
 * Collapsing is only worth a button when it hides something. Below this
 * much overflow the whole description is shown instead: a "Show more" that
 * reveals two more lines costs the reader more than it saves them.
 */
const DESCRIPTION_SLACK_CHARS = 200;

function StoryDescription({
  storyId,
  description,
}: {
  storyId: string;
  description: string;
}) {
  const [expanded, setExpanded] = React.useState(false);
  const [seenStoryId, setSeenStoryId] = React.useState(storyId);

  // The card is not remounted between stories - the room swaps its props -
  // so without this the next story opens already unfolded. Adjusting state
  // during render is React's documented pattern for exactly this.
  if (storyId !== seenStoryId) {
    setSeenStoryId(storyId);
    setExpanded(false);
  }

  const isLong = description.length > DESCRIPTION_PREVIEW_CHARS + DESCRIPTION_SLACK_CHARS;
  const shown =
    isLong && !expanded
      ? `${truncateAtWord(description, DESCRIPTION_PREVIEW_CHARS)}…`
      : description;

  return (
    <div className="mt-3">
      {/* `break-words`: tracker descriptions arrive with bare URLs in them,
          and one of those is a single unbreakable word wide enough to push
          the card off a phone screen. */}
      <p
        id={`story-description-${storyId}`}
        className="text-sm leading-relaxed break-words whitespace-pre-wrap text-muted-foreground"
      >
        {shown}
      </p>

      {isLong ? (
        <Button
          variant="link"
          size="sm"
          className="mt-1 px-0"
          aria-expanded={expanded}
          aria-controls={`story-description-${storyId}`}
          onClick={() => setExpanded((open) => !open)}
        >
          {expanded ? <ChevronUp /> : <ChevronDown />}
          {expanded ? 'Show less' : 'Show more'}
        </Button>
      ) : null}
    </div>
  );
}

export interface StoryCardProps {
  story: StoryDto;
  storyNumber: number;
  totalStories: number;
}

export function StoryCard({ story, storyNumber, totalStories }: StoryCardProps) {
  const priority = PRIORITY_STYLES[story.priority];

  return (
    <article className="rounded-xl border border-border bg-surface p-5 sm:p-6">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-muted-foreground tabular">
          Story {storyNumber} of {totalStories}
        </span>

        {story.externalKey ? (
          <>
            <span className="text-muted-foreground/40">·</span>
            {story.externalUrl ? (
              <a
                href={story.externalUrl}
                target="_blank"
                rel="noreferrer noopener"
                className="inline-flex items-center gap-1 rounded font-mono text-xs font-medium text-primary hover:underline"
              >
                {story.externalKey}
                <ExternalLink className="size-3" aria-hidden="true" />
              </a>
            ) : (
              <span className="font-mono text-xs font-medium text-muted-foreground">
                {story.externalKey}
              </span>
            )}
          </>
        ) : null}

        <Badge variant={priority.variant} className="ml-auto">
          {priority.label}
        </Badge>

        {story.finalEstimate ? (
          <Badge variant="success">Estimated · {story.finalEstimate}</Badge>
        ) : null}
      </div>

      <h2 className="text-xl leading-snug font-semibold text-balance sm:text-2xl">
        {story.title}
      </h2>

      {story.description ? (
        <StoryDescription storyId={story.id} description={story.description} />
      ) : null}

      {(story.labels.length > 0 || story.assignee) && (
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border pt-4">
          {story.assignee ? (
            <span className="inline-flex items-center gap-2 text-xs text-muted-foreground">
              <User className="size-3.5" aria-hidden="true" />
              <UserAvatar
                name={story.assignee.name}
                image={story.assignee.image}
                className="size-5"
              />
              {story.assignee.name}
            </span>
          ) : null}

          {story.labels.length > 0 ? (
            <span className="inline-flex flex-wrap items-center gap-1.5">
              <Tag className="size-3.5 text-muted-foreground" aria-hidden="true" />
              {story.labels.map((label) => (
                <Badge key={label} variant="outline" className="text-[11px]">
                  {label}
                </Badge>
              ))}
            </span>
          ) : null}
        </div>
      )}

      {story.roundCount > 1 ? (
        <p className={cn('mt-3 text-xs text-muted-foreground')}>
          Round {story.roundCount} · the team has re-voted{' '}
          {story.roundCount - 1 === 1 ? 'once' : `${story.roundCount - 1} times`}
        </p>
      ) : null}
    </article>
  );
}
