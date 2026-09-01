'use client';

import { Pause, Play, RotateCcw, Timer } from 'lucide-react';
import * as React from 'react';

import { Button } from '@/components/ui/button';
import type { TimerStateDto } from '@/lib/session/dto';
import { cn } from '@/lib/utils';

/**
 * Session timer.
 *
 * The server stores banked milliseconds plus the instant the current run
 * started; the ticking happens here. That way every client shows the same
 * time without the server having to push a tick every second, and the value
 * survives a reload.
 */

export function formatDuration(totalMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(totalMs / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const pad = (value: number) => String(value).padStart(2, '0');
  return hours > 0
    ? `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`
    : `${pad(minutes)}:${pad(seconds)}`;
}

export function elapsedMs(timer: TimerStateDto, now: number): number {
  if (!timer.running || !timer.startedAt) return timer.accumulatedMs;
  return timer.accumulatedMs + (now - new Date(timer.startedAt).getTime());
}

export interface SessionTimerProps {
  timer: TimerStateDto;
  canControl: boolean;
  pending?: boolean;
  onAction: (action: 'start' | 'pause' | 'reset') => void;
}

export function SessionTimer({
  timer,
  canControl,
  pending,
  onAction,
}: SessionTimerProps) {
  const [now, setNow] = React.useState(() => Date.now());

  React.useEffect(() => {
    if (!timer.running) return;
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [timer.running]);

  if (timer.mode === 'NONE') return null;

  const elapsed = elapsedMs(timer, now);
  const overrun =
    timer.perStorySeconds !== null && elapsed > timer.perStorySeconds * 1000;

  return (
    <div className="flex shrink-0 items-center gap-1">
      <span
        className={cn(
          'inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 text-sm font-medium tabular sm:px-2',
          overrun ? 'bg-destructive/10 text-destructive' : 'text-muted-foreground',
        )}
        role="timer"
        aria-label={`Session time ${formatDuration(elapsed)}`}
      >
        <Timer className="size-3.5" aria-hidden="true" />
        {formatDuration(elapsed)}
      </span>

      {canControl ? (
        <>
          <Button
            variant="ghost"
            size="icon-sm"
            disabled={pending}
            onClick={() => onAction(timer.running ? 'pause' : 'start')}
            aria-label={timer.running ? 'Pause the timer' : 'Start the timer'}
          >
            {timer.running ? <Pause /> : <Play />}
          </Button>
          {/* Start/pause is the control a moderator reaches for mid-session;
              reset is not, and on a phone the room header has no room for
              both. It stays available on the wider layouts. */}
          <Button
            variant="ghost"
            size="icon-sm"
            disabled={pending || (elapsed === 0 && !timer.running)}
            onClick={() => onAction('reset')}
            aria-label="Reset the timer"
            className="hidden sm:inline-flex"
          >
            <RotateCcw />
          </Button>
        </>
      ) : null}
    </div>
  );
}
