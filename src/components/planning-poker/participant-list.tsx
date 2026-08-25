'use client';

import { Check, Crown, Eye } from 'lucide-react';
import * as React from 'react';

import { Badge } from '@/components/ui/badge';
import { UserAvatar } from '@/components/ui/avatar';
import type { ParticipantDto, PresenceStatus } from '@/lib/session/dto';
import { cn } from '@/lib/utils';

/**
 * Who is in the room, what state they are in, and - after the reveal - what
 * they chose. Before the reveal this shows a tick, never a value.
 */

const PRESENCE_LABEL: Record<PresenceStatus, string> = {
  online: 'Connected',
  reconnecting: 'Reconnecting',
  offline: 'Away',
};

const PRESENCE_DOT: Record<PresenceStatus, string> = {
  online: 'bg-success',
  reconnecting: 'bg-warning animate-pulse',
  offline: 'bg-muted-foreground/50',
};

function PresenceDot({ presence }: { presence: PresenceStatus }) {
  return (
    <span
      className={cn(
        'absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full ring-2 ring-surface',
        PRESENCE_DOT[presence],
      )}
      title={PRESENCE_LABEL[presence]}
      aria-label={PRESENCE_LABEL[presence]}
    />
  );
}

export interface ParticipantListProps {
  participants: readonly ParticipantDto[];
  /** Values by user id. Only ever populated after a reveal. */
  revealedValues?: ReadonlyMap<string, string>;
  revealed: boolean;
  currentUserId: string;
}

export function ParticipantList({
  participants,
  revealedValues,
  revealed,
  currentUserId,
}: ParticipantListProps) {
  const voters = participants.filter((p) => p.role !== 'OBSERVER');
  const observers = participants.filter((p) => p.role === 'OBSERVER');

  return (
    <div className="space-y-5">
      <section>
        <h3 className="mb-2 px-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">
          Team members · {voters.length}
        </h3>
        <ul className="space-y-0.5">
          {voters.map((participant) => (
            <ParticipantRow
              key={participant.id}
              participant={participant}
              revealed={revealed}
              value={revealedValues?.get(participant.user.id) ?? null}
              isSelf={participant.user.id === currentUserId}
            />
          ))}
        </ul>
      </section>

      {observers.length > 0 ? (
        <section>
          <h3 className="mb-2 px-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">
            Observers · {observers.length}
          </h3>
          <ul className="space-y-0.5">
            {observers.map((participant) => (
              <ParticipantRow
                key={participant.id}
                participant={participant}
                revealed={revealed}
                value={null}
                isSelf={participant.user.id === currentUserId}
              />
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function ParticipantRow({
  participant,
  revealed,
  value,
  isSelf,
}: {
  participant: ParticipantDto;
  revealed: boolean;
  value: string | null;
  isSelf: boolean;
}) {
  const isObserver = participant.role === 'OBSERVER';
  const isModerator = participant.role === 'MODERATOR';

  return (
    <li
      className={cn(
        'flex items-center gap-3 rounded-lg px-2 py-1.5 transition-colors',
        isSelf && 'bg-primary-subtle/60',
      )}
    >
      <div className="relative shrink-0">
        <UserAvatar
          name={participant.user.name}
          image={participant.user.image}
          className="size-8"
        />
        <PresenceDot presence={participant.presence} />
      </div>

      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5 truncate text-sm font-medium">
          <span className="truncate">{participant.user.name}</span>
          {isSelf ? <span className="text-xs text-muted-foreground">(you)</span> : null}
          {isModerator ? (
            <Crown className="size-3 shrink-0 text-warning" aria-label="Moderator" />
          ) : null}
          {participant.user.isGuest ? (
            <Badge variant="muted" className="px-1 py-0 text-[10px]">
              Guest
            </Badge>
          ) : null}
        </p>
        {participant.presence !== 'online' ? (
          <p className="text-xs text-muted-foreground">
            {PRESENCE_LABEL[participant.presence]}
          </p>
        ) : null}
      </div>

      <div className="shrink-0">
        {isObserver ? (
          <Eye className="size-4 text-muted-foreground" aria-label="Observer" />
        ) : revealed && value !== null ? (
          <span className="text-sm font-semibold tabular">{value}</span>
        ) : participant.hasVoted ? (
          <Check className="size-4 text-success" aria-label="Voted" />
        ) : (
          <span className="text-xs text-muted-foreground" aria-label="Not voted yet">
            …
          </span>
        )}
      </div>
    </li>
  );
}
