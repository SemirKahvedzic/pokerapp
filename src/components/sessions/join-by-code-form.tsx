'use client';

import { AlertCircle, ArrowRight } from 'lucide-react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import * as React from 'react';

import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { normalizeSessionCode } from '@/lib/auth/constants';

/**
 * Code entry.
 *
 * Purely a navigator: it normalises what was typed and moves to the invite
 * page, which is where existence, passwords and guest rules are decided. That
 * keeps this form from becoming a way to probe which codes are real.
 */
export function JoinByCodeForm({
  isSignedIn,
  demoCode,
}: {
  isSignedIn: boolean;
  demoCode: string | null;
}) {
  const router = useRouter();
  const [code, setCode] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const normalized = normalizeSessionCode(code);

    if (!normalized) {
      setError('Session codes look like ABC-234.');
      return;
    }

    setError(null);
    router.push(`/join/${normalized}`);
  };

  return (
    <Card>
      <CardContent className="space-y-4 p-6">
        <form onSubmit={submit} className="space-y-4" noValidate>
          <div className="space-y-2">
            <Label htmlFor="session-code">Session code</Label>
            <Input
              id="session-code"
              value={code}
              onChange={(event) => setCode(event.target.value)}
              placeholder="ABC-234"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              aria-invalid={!!error}
              className="text-center font-mono text-lg tracking-[0.2em] uppercase"
            />
            {error ? (
              <p className="flex items-center gap-1.5 text-xs text-destructive">
                <AlertCircle className="size-3.5" />
                {error}
              </p>
            ) : null}
          </div>

          <Button type="submit" className="w-full">
            Continue
            <ArrowRight />
          </Button>
        </form>

        {demoCode ? (
          <Button
            variant="outline"
            className="w-full"
            onClick={() => router.push(`/join/${demoCode}`)}
          >
            Try the demo session
          </Button>
        ) : null}

        {!isSignedIn ? (
          <p className="text-center text-sm text-muted-foreground">
            Have an account?{' '}
            <Link href="/login" className="font-medium text-primary hover:underline">
              Sign in
            </Link>
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
