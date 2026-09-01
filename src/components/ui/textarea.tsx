import * as React from 'react';

import { cn } from '@/lib/utils';

export function Textarea({ className, ...props }: React.ComponentProps<'textarea'>) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        // See Input: under 16px, iOS zooms the page in on focus.
        'flex min-h-20 w-full rounded-md border border-input bg-surface px-3 py-2',
        'text-base sm:text-sm',
        'shadow-subtle transition-[color,box-shadow,border-color] outline-none',
        'placeholder:text-muted-foreground field-sizing-content',
        'focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40',
        'disabled:cursor-not-allowed disabled:opacity-50',
        'aria-invalid:border-destructive aria-invalid:ring-2 aria-invalid:ring-destructive/25',
        className,
      )}
      {...props}
    />
  );
}
