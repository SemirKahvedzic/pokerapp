'use client';

import * as React from 'react';

import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import type { ConnectionStatus } from '@/hooks/use-session-stream';
import { cn } from '@/lib/utils';

const STATUS_CONFIG: Record<
  ConnectionStatus,
  { label: string; detail: string; dot: string; text: string }
> = {
  connecting: {
    label: 'Connecting',
    detail: 'Opening the live connection to this session.',
    dot: 'bg-muted-foreground animate-pulse',
    text: 'text-muted-foreground',
  },
  connected: {
    label: 'Connected',
    detail: 'You are seeing this session live.',
    dot: 'bg-success',
    text: 'text-success',
  },
  reconnecting: {
    label: 'Reconnecting',
    detail: 'Connection interrupted. Nothing is lost - catching up now.',
    dot: 'bg-warning animate-pulse',
    text: 'text-warning',
  },
  offline: {
    label: 'Offline',
    detail: 'We cannot reach the server. Retrying in the background.',
    dot: 'bg-destructive',
    text: 'text-destructive',
  },
};

export function ConnectionIndicator({ status }: { status: ConnectionStatus }) {
  const config = STATUS_CONFIG[status];

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-1"
          role="status"
          aria-live="polite"
        >
          <span className={cn('size-2 rounded-full', config.dot)} aria-hidden="true" />
          <span className={cn('hidden text-xs font-medium sm:inline', config.text)}>
            {config.label}
          </span>
          <span className="sr-only">{config.label}</span>
        </span>
      </TooltipTrigger>
      <TooltipContent>{config.detail}</TooltipContent>
    </Tooltip>
  );
}
