import { redirect } from 'next/navigation';

import { getActor } from '@/lib/api/actor';

/**
 * The root is a router, not a landing page: this is an internal tool, so
 * there is nothing to sell and every visitor is heading somewhere specific.
 */
export default async function RootPage() {
  const actor = await getActor();
  if (!actor) redirect('/login');
  if (actor.isGuest) redirect('/join');
  redirect('/dashboard');
}
