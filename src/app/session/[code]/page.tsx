import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';

import { SessionRoom } from '@/components/planning-poker/session-room';
import { getActor } from '@/lib/api/actor';
import { normalizeSessionCode } from '@/lib/auth/constants';
import { canViewSession } from '@/lib/auth/permissions';
import { prisma } from '@/lib/db';
import { pageMetadata } from '@/lib/seo';
import { toAuthContext } from '@/lib/session/snapshot';

export const metadata: Metadata = pageMetadata({
  title: 'Planning room',
  description: 'Vote on the current story, reveal together and agree on an estimate.',
});

/**
 * The room.
 *
 * Resolves the human-typed code, then authorizes on the server before any
 * client code runs. Someone who has not joined is sent to the join screen
 * rather than shown an empty room.
 */
export default async function SessionPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code: rawCode } = await params;
  const code = normalizeSessionCode(rawCode);
  if (!code) notFound();

  const actor = await getActor();
  if (!actor) redirect(`/login?callbackUrl=/session/${code}`);

  const session = await prisma.planningSession.findUnique({
    where: { code },
    select: {
      id: true,
      createdById: true,
      status: true,
      allowObservers: true,
      participants: {
        where: { userId: actor.id },
        select: { userId: true, role: true },
      },
    },
  });

  if (!session) notFound();

  const authContext = toAuthContext(session, actor.id);

  if (!canViewSession(actor, authContext)) {
    redirect(`/join/${code}`);
  }

  return <SessionRoom sessionId={session.id} />;
}
