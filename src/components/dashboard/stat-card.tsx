import type { LucideIcon } from 'lucide-react';
import * as React from 'react';

import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

export interface StatCardProps {
  label: string;
  value: string;
  hint?: string;
  icon?: LucideIcon;
  className?: string;
}

export function StatCard({ label, value, hint, icon: Icon, className }: StatCardProps) {
  return (
    <Card className={className}>
      <CardContent className="p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-xs tracking-wide text-muted-foreground uppercase">
              {label}
            </p>
            <p className={cn('mt-1.5 text-2xl font-semibold tabular')}>{value}</p>
            {hint ? (
              <p className="mt-0.5 truncate text-xs text-muted-foreground">{hint}</p>
            ) : null}
          </div>
          {Icon ? (
            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary-subtle">
              <Icon className="size-4 text-accent-foreground" aria-hidden="true" />
            </span>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}

export function StatCardSkeleton() {
  return (
    <Card>
      <CardContent className="p-5">
        <Skeleton className="h-3 w-20" />
        <Skeleton className="mt-2.5 h-7 w-16" />
      </CardContent>
    </Card>
  );
}
