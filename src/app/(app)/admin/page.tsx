import { Shield } from 'lucide-react';
import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';

import { AdminPanel } from '@/components/admin/admin-panel';
import { StatCard } from '@/components/dashboard/stat-card';
import { GlobalRole } from '@/generated/prisma/enums';
import { getActor } from '@/lib/api/actor';
import { prisma } from '@/lib/db';
import { pageMetadata } from '@/lib/seo';
import { listAllIntegrations } from '@/lib/services/integration.service';
import { listSessionsForActor } from '@/lib/services/session.service';
import { listUsers } from '@/lib/services/user.service';
import { listSessionsQuerySchema } from '@/lib/validation/session';

export const metadata: Metadata = pageMetadata({
  title: 'Administration',
  description: 'Users, activity and application-wide settings.',
  path: '/admin',
});

export default async function AdminPage() {
  const actor = await getActor();
  if (!actor) redirect('/login');
  // Not a redirect: an admin-only page should not confirm that it exists.
  if (actor.globalRole !== GlobalRole.ADMIN) notFound();

  const [users, sessions, integrations, counts, auditLog] = await Promise.all([
    listUsers(actor, { includeGuests: false }),
    listSessionsForActor(
      actor,
      listSessionsQuerySchema.parse({ scope: 'all', pageSize: 50 }),
    ),
    listAllIntegrations(actor),
    Promise.all([
      prisma.user.count({ where: { isGuest: false } }),
      prisma.team.count(),
      prisma.planningSession.count(),
      prisma.story.count(),
    ]),
    prisma.auditLog.findMany({
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: {
        id: true,
        action: true,
        entityType: true,
        entityId: true,
        metadata: true,
        createdAt: true,
        actor: { select: { name: true } },
      },
    }),
  ]);

  const [userCount, teamCount, sessionCount, storyCount] = counts;

  return (
    <div className="space-y-6">
      <header className="flex items-center gap-3">
        <span className="flex size-9 items-center justify-center rounded-lg bg-primary-subtle">
          <Shield className="size-4 text-accent-foreground" />
        </span>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Administration</h1>
          <p className="text-sm text-muted-foreground">
            Users, activity and application-wide settings.
          </p>
        </div>
      </header>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Users" value={String(userCount)} />
        <StatCard label="Teams" value={String(teamCount)} />
        <StatCard label="Sessions" value={String(sessionCount)} />
        <StatCard label="Stories" value={String(storyCount)} />
      </div>

      <AdminPanel
        initialUsers={users}
        initialSessions={{ items: sessions.items, total: sessions.total }}
        initialIntegrations={integrations}
        currentUserId={actor.id}
        auditLog={auditLog.map((entry) => ({
          id: entry.id,
          action: entry.action,
          entityType: entry.entityType,
          entityId: entry.entityId,
          actorName: entry.actor?.name ?? 'System',
          createdAt: entry.createdAt.toISOString(),
        }))}
      />
    </div>
  );
}
