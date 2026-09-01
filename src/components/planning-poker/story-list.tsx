'use client';

import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import { restrictToVerticalAxis } from '@dnd-kit/modifiers';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Check, GripVertical, MoreHorizontal, SkipForward, Trash2 } from 'lucide-react';
import * as React from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { EmptyState } from '@/components/ui/empty-state';
import type { StorySummaryDto } from '@/lib/session/dto';
import { cn } from '@/lib/utils';

/**
 * The backlog for this session.
 *
 * Reordering is drag-and-drop with a keyboard fallback, and reports the
 * destination index rather than a position - the server owns the ordering.
 */

const STATUS_BADGE = {
  PENDING: { label: 'Pending', variant: 'muted' },
  VOTING: { label: 'Voting', variant: 'info' },
  REVEALED: { label: 'Revealed', variant: 'warning' },
  ESTIMATED: { label: 'Estimated', variant: 'success' },
  SKIPPED: { label: 'Skipped', variant: 'muted' },
} as const;

export interface StoryListProps {
  stories: readonly StorySummaryDto[];
  currentStoryId: string | null;
  canManage: boolean;
  onSelect: (storyId: string) => void;
  onReorder: (storyId: string, toIndex: number) => void;
  onDelete: (storyId: string) => void;
  onDuplicate: (storyId: string) => void;
}

export function StoryList({
  stories,
  currentStoryId,
  canManage,
  onSelect,
  onReorder,
  onDelete,
  onDuplicate,
}: StoryListProps) {
  const sensors = useSensors(
    // A small activation distance keeps a plain click from starting a drag.
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const ids = React.useMemo(() => stories.map((story) => story.id), [stories]);

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    const toIndex = ids.indexOf(String(over.id));
    if (toIndex >= 0) onReorder(String(active.id), toIndex);
  };

  if (stories.length === 0) {
    return (
      <EmptyState
        title="No stories yet"
        description="Add stories to estimate, or import them from your tracker."
      />
    );
  }

  if (!canManage) {
    return (
      <ul className="space-y-1">
        {stories.map((story, index) => (
          <StoryRow
            key={story.id}
            story={story}
            index={index}
            isCurrent={story.id === currentStoryId}
            canManage={false}
            onSelect={onSelect}
            onDelete={onDelete}
            onDuplicate={onDuplicate}
          />
        ))}
      </ul>
    );
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      modifiers={[restrictToVerticalAxis]}
      onDragEnd={handleDragEnd}
    >
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        <ul className="space-y-1">
          {stories.map((story, index) => (
            <SortableStoryRow
              key={story.id}
              story={story}
              index={index}
              isCurrent={story.id === currentStoryId}
              onSelect={onSelect}
              onDelete={onDelete}
              onDuplicate={onDuplicate}
            />
          ))}
        </ul>
      </SortableContext>
    </DndContext>
  );
}

interface RowProps {
  story: StorySummaryDto;
  index: number;
  isCurrent: boolean;
  canManage: boolean;
  onSelect: (storyId: string) => void;
  onDelete: (storyId: string) => void;
  onDuplicate: (storyId: string) => void;
  dragHandle?: React.ReactNode;
}

function StoryRow({
  story,
  index,
  isCurrent,
  canManage,
  onSelect,
  onDelete,
  onDuplicate,
  dragHandle,
}: RowProps) {
  const badge = STATUS_BADGE[story.status];

  return (
    <li
      className={cn(
        'group flex items-center gap-2 rounded-lg border px-2 py-2.5 transition-colors sm:py-2',
        isCurrent
          ? 'border-primary/40 bg-primary-subtle/60'
          : 'border-transparent hover:bg-muted',
      )}
    >
      {dragHandle}

      <button
        type="button"
        onClick={() => onSelect(story.id)}
        className="min-w-0 flex-1 cursor-pointer text-left"
        aria-current={isCurrent ? 'true' : undefined}
      >
        <span className="flex items-center gap-2">
          <span className="w-5 shrink-0 text-xs text-muted-foreground tabular">
            {index + 1}
          </span>
          {story.externalKey ? (
            <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
              {story.externalKey}
            </span>
          ) : null}
          <span
            className={cn(
              'truncate text-sm',
              story.status === 'SKIPPED' && 'text-muted-foreground line-through',
            )}
          >
            {story.title}
          </span>
        </span>
      </button>

      {story.finalEstimate ? (
        <span className="inline-flex size-6 shrink-0 items-center justify-center rounded bg-success/15 text-xs font-semibold text-success tabular">
          {story.finalEstimate}
        </span>
      ) : (
        <Badge variant={badge.variant} className="shrink-0">
          {badge.label}
        </Badge>
      )}

      {canManage ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              // `touch:` is what makes this reachable at all on a phone or an
              // iPad: Tailwind compiles `group-hover:` inside
              // `@media (hover: hover)`, so without it the button stays at
              // opacity 0 forever on a touch screen.
              className="shrink-0 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 touch:opacity-100"
              aria-label={`Actions for ${story.title}`}
            >
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => onSelect(story.id)}>
              <Check />
              Estimate this story
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onDuplicate(story.id)}>
              <SkipForward />
              Duplicate
            </DropdownMenuItem>
            <DropdownMenuItem variant="destructive" onSelect={() => onDelete(story.id)}>
              <Trash2 />
              Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </li>
  );
}

function SortableStoryRow(props: Omit<RowProps, 'canManage' | 'dragHandle'>) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: props.story.id });

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(isDragging && 'z-10 opacity-80')}
    >
      <StoryRow
        {...props}
        canManage
        dragHandle={
          <button
            type="button"
            className="shrink-0 cursor-grab touch-none rounded p-2 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 active:cursor-grabbing sm:p-1 touch:opacity-100"
            aria-label={`Reorder ${props.story.title}`}
            {...attributes}
            {...listeners}
          >
            <GripVertical className="size-4" />
          </button>
        }
      />
    </div>
  );
}
