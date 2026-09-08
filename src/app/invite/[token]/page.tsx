import type { Metadata } from 'next';
import { Spade, Users } from 'lucide-react';
import Link from 'next/link';

import { AcceptInviteCard } from '@/components/teams/accept-invite-card';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { getActor } from '@/lib/api/actor';
import { pageMetadata } from '@/lib/seo';
import { previewTeamInvite } from '@/lib/services/team.service';

export const metadata: Metadata = pageMetadata({
  title: 'Team invite',
  description: 'Accept an invitation to join a team on Roarington Poker.',
});

/**
 * Where an invite link lands.
 *
 * Public, because the whole point is that the person may not have an account
 * yet. It shows the team's name and size and nothing else: an invalid or
 * expired link must not become a way to ask which teams exist.
 */
export default async function TeamInvitePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const actor = await getActor();
  const invite = await previewTeamInvite(actor, token);

  const signInHref = `/login?callbackUrl=${encodeURIComponent(`/invite/${token}`)}`;
  const registerHref = `/register?callbackUrl=${encodeURIComponent(`/invite/${token}`)}`;

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="gutter-x py-6 [--gutter:1.5rem]">
        <Link
          href="/"
          className="inline-flex items-center gap-2 rounded font-semibold tracking-tight"
        >
          <Spade className="size-5 text-primary" aria-hidden="true" />
          Roarington Poker
        </Link>
      </header>

      <main className="gutter-b gutter-x flex flex-1 items-center justify-center [--gutter-b:4rem]">
        <div className="w-full max-w-md">
          {invite === null ? (
            <Card>
              <CardContent className="space-y-4 p-6 text-center">
                <h1 className="text-xl font-semibold tracking-tight">
                  This invite is no longer valid
                </h1>
                <p className="text-sm text-muted-foreground">
                  Invite links expire after seven days. Ask whoever sent it for a fresh
                  one.
                </p>
                <Button asChild variant="outline">
                  <Link href="/dashboard">Go to the app</Link>
                </Button>
              </CardContent>
            </Card>
          ) : (
            <Card>
              <CardContent className="space-y-5 p-6">
                <div className="space-y-1.5 text-center">
                  <span className="inline-flex size-11 items-center justify-center rounded-xl bg-primary-subtle">
                    <Users className="size-5 text-accent-foreground" aria-hidden="true" />
                  </span>
                  <h1 className="text-xl font-semibold tracking-tight">
                    Join {invite.teamName}
                  </h1>
                  <p className="text-sm text-muted-foreground">
                    {invite.memberCount} member{invite.memberCount === 1 ? '' : 's'} ·
                    planning sessions, estimates and history are shared with the team.
                  </p>
                </div>

                {actor === null || actor.isGuest ? (
                  <div className="space-y-2">
                    {/*
                     * A guest account exists only for the session it joined and
                     * cannot hold a team membership, so the way in is the same as
                     * for a stranger: make a real account.
                     */}
                    <Button asChild className="w-full">
                      <Link href={registerHref}>Create an account</Link>
                    </Button>
                    <Button asChild variant="outline" className="w-full">
                      <Link href={signInHref}>I already have one</Link>
                    </Button>
                    <p className="pt-1 text-center text-xs text-muted-foreground">
                      You will come back here once you are signed in.
                    </p>
                  </div>
                ) : (
                  <AcceptInviteCard
                    token={token}
                    teamName={invite.teamName}
                    alreadyMember={invite.alreadyMember}
                  />
                )}
              </CardContent>
            </Card>
          )}
        </div>
      </main>
    </div>
  );
}
