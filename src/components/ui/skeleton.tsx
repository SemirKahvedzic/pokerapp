import * as React from 'react';

import { cn } from '@/lib/utils';

/**
 * Loading placeholder.
 *
 * Skeletons should mirror the shape of what is coming so the layout does not
 * jump when real data lands - that jump is more jarring than the wait.
 */
export function Skeleton({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="skeleton"
      aria-hidden="true"
      className={cn('animate-shimmer rounded-md bg-muted', className)}
      {...props}
    />
  );
}
