import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';

import { AppSidebar, MobileNav } from '@/components/layout/app-nav';
import { ThemeToggle } from '@/components/layout/theme-toggle';
import { UserMenu } from '@/components/layout/user-menu';
import { GlobalRole } from '@/generated/prisma/enums';
import { getActor } from '@/lib/api/actor';

/**
 * Signed-in application shell.
 *
 * The session is resolved here on the server. Middleware already redirects
 * anonymous visitors, but this check is the one that actually protects the
 * page - middleware can be bypassed by a direct RSC request.
 */
export default async function AppLayout({ children }: { children: ReactNode }) {
  const actor = await getActor();
  if (!actor) redirect('/login');

  // A guest belongs in a session room, not in the product shell.
  if (actor.isGuest) redirect('/join');

  const isAdmin = actor.globalRole === GlobalRole.ADMIN;

  return (
    <div className="flex min-h-dvh">
      <AppSidebar isAdmin={isAdmin} />

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="gutter-x sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-border bg-background/85 backdrop-blur">
          <MobileNav isAdmin={isAdmin} />
          <div className="flex-1" />
          <ThemeToggle />
          <UserMenu
            name={actor.name}
            email={actor.email}
            image={actor.image}
            isAdmin={isAdmin}
          />
        </header>

        <main className="gutter-b gutter-x flex-1 pt-6 [--gutter-b:1.5rem] sm:[--gutter:1.5rem] lg:[--gutter:2rem]">
          <div className="mx-auto w-full max-w-6xl">{children}</div>
        </main>
      </div>
    </div>
  );
}
