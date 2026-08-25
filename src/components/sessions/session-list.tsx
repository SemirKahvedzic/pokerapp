import { ArrowRight, Users } from 'lucide-react';
import Link from 'next/link';
import * as React from 'react';

import { Card, CardContent } from '@/components/ui/card';
import { formatDurationMinutes, formatRelative } from '@/lib/format';
import type { SessionListItem } from '@/lib/services/session.service';

import { SessionStatusBadge } from './session-status-badge';

/**
 * Session rows for the dashboard, the sessions page and history.
 *
 * One component for all three so a session looks identical wherever it is
 * listed, and only the surrounding filters differ.
 */
export function SessionList({
  sessions,
  hrefFor,
}: {
  sessions: readonly SessionListItem[];
  hrefFor?: (session: SessionListItem) => string;
}) {
  return (
    <ul className="space-y-2">
      {sessions.map((session) => {
        const href =
          hrefFor?.(session) ??
          (session.status === 'COMPLETED'
            ? `/session/${session.code}/summary`
            : `/session/${session.code}`);

        return (
          <li key={session.id}>
            <Card className="transition-colors hover:border-primary/40">
              <CardContent className="p-4">
                <Link href={href} className="group flex items-center gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate font-medium">{session.name}</span>
                      <SessionStatusBadge status={session.status} />
                    </div>
                    <p className="mt-1 truncate text-sm text-muted-foreground">
                      {session.team ? `${session.team.name} · ` : ''}
                      {formatRelative(session.createdAt)}
                    </p>
                  </div>

                  <dl className="hidden gap-6 text-sm sm:flex">
                    <div className="text-right">
                      <dt className="text-xs text-muted-foreground">Stories</dt>
                      <dd className="font-medium tabular">
                        {session.estimatedCount}/{session.storyCount}
                      </dd>
                    </div>
                    <div className="text-right">
                      <dt className="text-xs text-muted-foreground">Duration</dt>
                      <dd className="font-medium tabular">
                        {formatDurationMinutes(session.durationMs)}
                      </dd>
                    </div>
                    <div className="text-right">
                      <dt className="text-xs text-muted-foreground">People</dt>
                      <dd className="inline-flex items-center gap-1 font-medium tabular">
                        <Users className="size-3.5 text-muted-foreground" />
                        {session.participantCount}
                      </dd>
                    </div>
                  </dl>

                  <ArrowRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                </Link>
              </CardContent>
            </Card>
          </li>
        );
      })}
    </ul>
  );
}
