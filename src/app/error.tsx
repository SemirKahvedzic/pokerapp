'use client';

import { AlertTriangle } from 'lucide-react';
import { useEffect } from 'react';

import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';

/**
 * Route-level error boundary.
 *
 * Shows a sentence, never the thrown message: a server error can carry table
 * names or query fragments. The digest is enough to find it in the logs.
 */
export default function RouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="flex min-h-[60dvh] items-center justify-center p-6">
      <EmptyState
        icon={AlertTriangle}
        title="Something went wrong"
        description="We hit an unexpected problem. Trying again usually helps."
        action={
          <div className="flex flex-wrap justify-center gap-2">
            <Button onClick={reset}>Try again</Button>
            {error.digest ? (
              <span className="self-center text-xs text-muted-foreground">
                Reference: {error.digest}
              </span>
            ) : null}
          </div>
        }
        className="max-w-md"
      />
    </div>
  );
}
