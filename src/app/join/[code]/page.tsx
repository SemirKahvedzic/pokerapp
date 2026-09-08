import type { Metadata } from 'next';
import { Spade } from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import { JoinSessionCard } from '@/components/sessions/join-session-card';
import { getActor } from '@/lib/api/actor';
import { normalizeSessionCode } from '@/lib/auth/constants';
import { prisma } from '@/lib/db';
import { pageMetadata } from '@/lib/seo';

export const metadata: Metadata = pageMetadata({
  title: 'Join a session',
  description: 'Join this Planning Poker session with the code you were given.',
});

/**
 * The invite-link landing page.
 *
 * Public: this is the URL people paste into a meeting invite, so it has to
 * work for someone who is not signed in. It shows only what the join decision
 * needs - never the backlog or the participants.
 */
export default async function JoinByLinkPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code: rawCode } = await params;
  const code = normalizeSessionCode(rawCode);
  if (!code) notFound();

  const [actor, session] = await Promise.all([
    getActor(),
    prisma.planningSession.findUnique({
      where: { code },
      select: {
        id: true,
        code: true,
        name: true,
        description: true,
        status: true,
        allowGuests: true,
        allowObservers: true,
        passwordHash: true,
        team: { select: { name: true } },
        createdBy: { select: { name: true } },
        _count: { select: { participants: true, stories: true } },
      },
    }),
  ]);

  if (!session) notFound();

  const alreadyJoined = actor
    ? (await prisma.sessionParticipant.count({
        where: { sessionId: session.id, userId: actor.id },
      })) > 0
    : false;

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="gutter-x py-6 [--gutter:1.5rem]">
        <Link
          href="/"
          className="inline-flex items-center gap-2 rounded font-semibold tracking-tight"
        >
          <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Spade className="size-4" />
          </span>
          Roarington Poker
        </Link>
      </header>

      <main className="gutter-b gutter-x flex flex-1 items-center justify-center [--gutter-b:4rem]">
        <div className="w-full max-w-md">
          <JoinSessionCard
            session={{
              id: session.id,
              code: session.code,
              name: session.name,
              description: session.description,
              status: session.status,
              teamName: session.team?.name ?? null,
              hostName: session.createdBy.name,
              participantCount: session._count.participants,
              storyCount: session._count.stories,
              requiresPassword: session.passwordHash !== null,
              allowGuests: session.allowGuests,
              allowObservers: session.allowObservers,
            }}
            isSignedIn={Boolean(actor)}
            alreadyJoined={alreadyJoined}
          />
        </div>
      </main>
    </div>
  );
}
