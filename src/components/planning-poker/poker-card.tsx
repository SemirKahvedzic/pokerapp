'use client';

import { cva, type VariantProps } from 'class-variance-authority';
import * as React from 'react';

import { cn } from '@/lib/utils';

/**
 * A single estimation card.
 *
 * Sized generously at every breakpoint: on a phone this is the one control
 * that matters, and a card you have to aim at is worse than no app at all.
 */

const cardSurface = cva(
  [
    'relative flex select-none items-center justify-center rounded-xl border-2',
    'font-semibold tabular transition-all duration-200 ease-out',
  ],
  {
    variants: {
      size: {
        sm: 'h-14 w-10 text-sm',
        md: 'h-[4.75rem] w-[3.25rem] text-lg sm:h-20 sm:w-14 sm:text-xl',
        lg: 'h-24 w-[4.25rem] text-2xl',
      },
    },
    defaultVariants: { size: 'md' },
  },
);

export interface PokerCardProps
  extends
    Omit<React.ComponentProps<'button'>, 'onSelect'>,
    VariantProps<typeof cardSurface> {
  value: string;
  selected?: boolean;
  onSelect?: (value: string) => void;
}

export function PokerCard({
  value,
  selected = false,
  size,
  disabled,
  onSelect,
  className,
  ...props
}: PokerCardProps) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      aria-label={`Estimate ${value}`}
      disabled={disabled}
      onClick={() => onSelect?.(value)}
      className={cn(
        cardSurface({ size }),
        'cursor-pointer',
        // Resting state
        'border-border bg-surface text-foreground shadow-subtle',
        // Lift on hover, so the deck feels physical without being noisy
        'hover:-translate-y-1.5 hover:border-primary/50 hover:shadow-card-hover',
        'focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
        'focus-visible:ring-offset-background focus-visible:outline-none',
        // Chosen: stays lifted and adopts the brand colour
        selected && [
          'animate-vote-pop border-primary bg-primary text-primary-foreground',
          'shadow-card-hover hover:border-primary',
        ],
        disabled && 'pointer-events-none opacity-40 hover:translate-y-0',
        className,
      )}
      {...props}
    >
      {value}
    </button>
  );
}

/**
 * A participant's card on the table: face-down while voting, flipping to
 * reveal the value.
 *
 * The flip is a real 3D rotation of two stacked faces rather than a width
 * animation, which is what makes it read as a card turning over.
 */
export interface RevealCardProps {
  value: string | null;
  revealed: boolean;
  /** Staggers the flip so the table turns over as a wave, not all at once. */
  index?: number;
  hasVoted: boolean;
  size?: 'sm' | 'md';
}

export function RevealCard({
  value,
  revealed,
  index = 0,
  hasVoted,
  size = 'md',
}: RevealCardProps) {
  const dimensions =
    size === 'sm' ? 'h-14 w-10 text-sm' : 'h-[4.5rem] w-[3.25rem] text-lg';

  if (!hasVoted) {
    return (
      <div
        aria-label="Waiting for a vote"
        className={cn(
          dimensions,
          'flex items-center justify-center rounded-xl border-2 border-dashed',
          'border-border bg-surface-sunken text-muted-foreground',
        )}
      >
        <span className="text-xl leading-none opacity-50">·</span>
      </div>
    );
  }

  return (
    <div className={cn(dimensions, 'perspective-1000')}>
      <div
        className={cn(
          'preserve-3d relative size-full transition-transform duration-500',
          revealed && 'rotate-y-180',
        )}
        style={{ transitionDelay: `${Math.min(index, 12) * 60}ms` }}
      >
        {/* Back: patterned, deliberately opaque - this is the hidden state */}
        <div
          className={cn(
            'backface-hidden absolute inset-0 flex items-center justify-center',
            'rounded-xl border-2 border-transparent shadow-raised',
          )}
          style={{
            backgroundImage:
              'repeating-linear-gradient(45deg, var(--card-back-from) 0 6px, var(--card-back-to) 6px 12px)',
          }}
          aria-hidden={revealed}
        >
          <span className="sr-only">Vote submitted, not yet revealed</span>
        </div>

        {/* Front: the value, only ever populated after the server reveals */}
        <div
          className={cn(
            'backface-hidden rotate-y-180 absolute inset-0 flex items-center justify-center',
            'rounded-xl border-2 border-primary bg-surface font-semibold tabular',
            'text-foreground shadow-raised',
          )}
          aria-hidden={!revealed}
        >
          {value ?? '–'}
        </div>
      </div>
    </div>
  );
}
