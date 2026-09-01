import * as React from 'react';

import { cn } from '@/lib/utils';

export function Input({ className, type, ...props }: React.ComponentProps<'input'>) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        // 16px text below `sm` is not a style choice: iOS Safari zooms the
        // whole page in when a field smaller than that takes focus, and it
        // never zooms back out.
        'flex h-10 w-full min-w-0 rounded-md border border-input bg-surface px-3 py-1',
        'text-base sm:h-9 sm:text-sm',
        'shadow-subtle transition-[color,box-shadow,border-color] outline-none',
        'placeholder:text-muted-foreground',
        'file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium',
        'focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40',
        'disabled:cursor-not-allowed disabled:opacity-50',
        'aria-invalid:border-destructive aria-invalid:ring-2 aria-invalid:ring-destructive/25',
        className,
      )}
      {...props}
    />
  );
}
