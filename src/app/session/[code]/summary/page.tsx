import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';

import { SessionSummaryView } from '@/components/sessions/session-summary-view';
import { getActor } from '@/lib/api/actor';
import { normalizeSessionCode } from '@/lib/auth/constants';
import { isAppError } from '@/lib/api/errors';
import { pageMetadata } from '@/lib/seo';
import { getSessionSummary } from '@/lib/services/summary.service';

export const metadata: Metadata = pageMetadata({
  title: 'Session summary',
  description: 'What the team estimated in this session, story by story.',
});

export default async function SessionSummaryPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code: rawCode } = await params;
  const code = normalizeSessionCode(rawCode);
  if (!code) notFound();

  const actor = await getActor();
  if (!actor) redirect(`/login?callbackUrl=/session/${code}/summary`);

  // The fetch is wrapped, not the render: an error thrown while React renders
  // would not be caught here anyway, and JSX inside a try/catch invites that
  // misunderstanding.
  let summary;
  try {
    summary = await getSessionSummary(actor, { code });
  } catch (error) {
    // A 403 means "not your session", which the visitor should not be able to
    // distinguish from "no such session".
    if (isAppError(error) && (error.status === 403 || error.status === 404)) notFound();
    throw error;
  }

  return <SessionSummaryView summary={summary} />;
}
