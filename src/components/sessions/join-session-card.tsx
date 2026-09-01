'use client';

import { AlertCircle, Eye, Lock, Users } from 'lucide-react';
import { signIn } from 'next-auth/react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import * as React from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { ParticipantRole, type SessionStatus } from '@/generated/prisma/enums';
import { ApiError, api } from '@/lib/api/client';
import { GUEST_NAME_RULES } from '@/lib/auth/constants';

/**
 * The invite screen.
 *
 * Three ways in, depending on who is looking: an existing participant walks
 * straight back into the room, a signed-in colleague picks a role, and an
 * outsider either signs in or joins as a named guest.
 */

export interface JoinSessionCardProps {
  session: {
    id: string;
    code: string;
    name: string;
    description: string | null;
    status: SessionStatus;
    teamName: string | null;
    hostName: string;
    participantCount: number;
    storyCount: number;
    requiresPassword: boolean;
    allowGuests: boolean;
    allowObservers: boolean;
  };
  isSignedIn: boolean;
  alreadyJoined: boolean;
}

export function JoinSessionCard({
  session,
  isSignedIn,
  alreadyJoined,
}: JoinSessionCardProps) {
  const router = useRouter();

  const [guestName, setGuestName] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [asObserver, setAsObserver] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  const closed = session.status === 'COMPLETED' || session.status === 'CANCELLED';

  const enterRoom = () => router.push(`/session/${session.code}`);

  const joinAsMember = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/api/sessions/${session.id}/join`, {
        role: asObserver ? ParticipantRole.OBSERVER : ParticipantRole.VOTER,
        ...(session.requiresPassword ? { password } : {}),
      });
      enterRoom();
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause.message
          : 'We could not join you to this session.',
      );
      setBusy(false);
    }
  };

  const joinAsGuest = async () => {
    setBusy(true);
    setError(null);

    const result = await signIn('guest', {
      code: session.code,
      displayName: guestName,
      password,
      redirect: false,
    });

    if (!result || result.error) {
      setError(
        session.requiresPassword
          ? 'Check the session password and your name, then try again.'
          : 'We could not join you to this session.',
      );
      setBusy(false);
      return;
    }

    // The guest identity now exists; joining as a participant is the next step.
    try {
      await api.post(`/api/sessions/${session.id}/join`, {
        role: asObserver ? ParticipantRole.OBSERVER : ParticipantRole.VOTER,
        ...(session.requiresPassword ? { password } : {}),
      });
      enterRoom();
      router.refresh();
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause.message
          : 'We could not join you to this session.',
      );
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline" className="font-mono">
            {session.code}
          </Badge>
          {session.requiresPassword ? (
            <Badge variant="muted" className="gap-1">
              <Lock className="size-3" />
              Password
            </Badge>
          ) : null}
          {closed ? <Badge variant="muted">Finished</Badge> : null}
        </div>

        <CardTitle className="mt-1 text-xl">{session.name}</CardTitle>
        <CardDescription>
          Hosted by {session.hostName}
          {session.teamName ? ` · ${session.teamName}` : ''}
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        {session.description ? (
          <p className="text-sm text-muted-foreground">{session.description}</p>
        ) : null}

        <div className="flex gap-4 text-sm text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <Users className="size-4" />
            {session.participantCount} joined
          </span>
          <span>
            {session.storyCount} {session.storyCount === 1 ? 'story' : 'stories'}
          </span>
        </div>

        <Separator />

        {error ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
          >
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <span>{error}</span>
          </div>
        ) : null}

        {closed ? (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              This planning session has finished and is no longer accepting participants.
            </p>
            {isSignedIn ? (
              <Button variant="outline" className="w-full" asChild>
                <Link href={`/session/${session.code}/summary`}>View the summary</Link>
              </Button>
            ) : null}
          </div>
        ) : alreadyJoined ? (
          <Button className="w-full" onClick={enterRoom}>
            Back to the session
          </Button>
        ) : (
          <div className="space-y-4">
            {!isSignedIn ? (
              <div className="space-y-2">
                <Label htmlFor="guest-name">Your name</Label>
                <Input
                  id="guest-name"
                  value={guestName}
                  onChange={(event) => setGuestName(event.target.value)}
                  placeholder="Alex Johnson"
                  maxLength={GUEST_NAME_RULES.maxLength}
                  autoComplete="name"
                />
                <p className="text-xs text-muted-foreground">
                  This is what the team will see on your card.
                </p>
              </div>
            ) : null}

            {session.requiresPassword ? (
              <div className="space-y-2">
                <Label htmlFor="session-password">Session password</Label>
                <Input
                  id="session-password"
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="off"
                />
              </div>
            ) : null}

            {session.allowObservers ? (
              <label className="flex cursor-pointer items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={asObserver}
                  onChange={(event) => setAsObserver(event.target.checked)}
                  className="mt-0.5 size-5 rounded border-input accent-[var(--color-primary)] sm:size-4"
                />
                <span>
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <Eye className="size-3.5" />
                    Join as an observer
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    Watch the session without voting.
                  </span>
                </span>
              </label>
            ) : null}

            {isSignedIn ? (
              <Button
                className="w-full"
                loading={busy}
                onClick={() => void joinAsMember()}
              >
                Join session
              </Button>
            ) : session.allowGuests ? (
              <>
                <Button
                  className="w-full"
                  loading={busy}
                  disabled={guestName.trim().length < GUEST_NAME_RULES.minLength}
                  onClick={() => void joinAsGuest()}
                >
                  Join as guest
                </Button>
                <p className="text-center text-sm text-muted-foreground">
                  Have an account?{' '}
                  <Link
                    href={`/login?callbackUrl=/join/${session.code}`}
                    className="font-medium text-primary hover:underline"
                  >
                    Sign in
                  </Link>
                </p>
              </>
            ) : (
              <div className="space-y-3">
                <p className="text-sm text-muted-foreground">
                  This session is open to signed-in team members only.
                </p>
                <Button className="w-full" asChild>
                  <Link href={`/login?callbackUrl=/join/${session.code}`}>
                    Sign in to join
                  </Link>
                </Button>
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
