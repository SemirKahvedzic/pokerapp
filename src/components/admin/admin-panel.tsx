'use client';

import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import Link from 'next/link';
import * as React from 'react';

import { SessionStatusBadge } from '@/components/sessions/session-status-badge';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { UserAvatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { toast } from '@/components/ui/toaster';
import { GlobalRole } from '@/generated/prisma/enums';
import { ApiError, api } from '@/lib/api/client';
import { formatDateTime, formatRelative } from '@/lib/format';
import type { AdminIntegrationSummary } from '@/lib/services/integration.service';
import type { SessionListItem } from '@/lib/services/session.service';
import type { PublicUserDto } from '@/lib/services/user.service';

export interface AuditEntryView {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  actorName: string;
  createdAt: string;
}

const USERS_KEY = ['admin', 'users'] as const;
const INTEGRATIONS_KEY = ['admin', 'integrations'] as const;

/** How many sessions the housekeeping table loads at a time. */
const SESSIONS_PAGE_SIZE = 50;

export interface AdminSessionsPage {
  items: SessionListItem[];
  total: number;
}

export function AdminPanel({
  initialUsers,
  initialSessions,
  initialIntegrations,
  currentUserId,
  auditLog,
}: {
  initialUsers: PublicUserDto[];
  initialSessions: AdminSessionsPage;
  initialIntegrations: AdminIntegrationSummary[];
  currentUserId: string;
  auditLog: AuditEntryView[];
}) {
  return (
    <Tabs defaultValue="users">
      <TabsList>
        <TabsTrigger value="users">Users</TabsTrigger>
        <TabsTrigger value="sessions">Sessions</TabsTrigger>
        <TabsTrigger value="trackers">Trackers</TabsTrigger>
        <TabsTrigger value="audit">Audit log</TabsTrigger>
      </TabsList>

      <TabsContent value="users">
        <UsersTab initialUsers={initialUsers} currentUserId={currentUserId} />
      </TabsContent>

      <TabsContent value="sessions">
        <SessionsTab initialSessions={initialSessions} />
      </TabsContent>

      <TabsContent value="trackers">
        <TrackersTab initialIntegrations={initialIntegrations} />
      </TabsContent>

      <TabsContent value="audit">
        <AuditTab entries={auditLog} />
      </TabsContent>
    </Tabs>
  );
}

function UsersTab({
  initialUsers,
  currentUserId,
}: {
  initialUsers: PublicUserDto[];
  currentUserId: string;
}) {
  const queryClient = useQueryClient();
  const [search, setSearch] = React.useState('');

  const query = useQuery({
    queryKey: USERS_KEY,
    queryFn: async () =>
      (await api.get<{ users: PublicUserDto[] }>('/api/admin/users')).users,
    initialData: initialUsers,
  });

  const onError = (error: unknown) => {
    toast.error(error instanceof ApiError ? error.message : 'Something went wrong.');
  };

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: USERS_KEY });
  };

  const setActive = useMutation({
    mutationFn: ({ userId, isActive }: { userId: string; isActive: boolean }) =>
      api.patch(`/api/admin/users/${userId}`, { isActive }),
    onSuccess: () => {
      invalidate();
      toast.success('User updated');
    },
    onError,
  });

  const setRole = useMutation({
    mutationFn: ({ userId, globalRole }: { userId: string; globalRole: GlobalRole }) =>
      api.patch(`/api/admin/users/${userId}`, { globalRole }),
    onSuccess: () => {
      invalidate();
      toast.success('Role updated');
    },
    onError,
  });

  const term = search.trim().toLowerCase();
  const users = query.data.filter(
    (user) =>
      term.length === 0 ||
      user.name.toLowerCase().includes(term) ||
      (user.email ?? '').toLowerCase().includes(term),
  );

  return (
    <Card>
      <CardContent className="space-y-4 p-5">
        <Input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search users"
          className="max-w-sm"
        />

        <Table className="min-w-[46rem]">
          <TableHeader>
            <TableRow>
              <TableHead>Person</TableHead>
              <TableHead>Role</TableHead>
              <TableHead>Last active</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {users.map((user) => {
              const isSelf = user.id === currentUserId;
              return (
                <TableRow key={user.id}>
                  <TableCell>
                    <span className="flex items-center gap-3">
                      <UserAvatar
                        name={user.name}
                        image={user.image}
                        className="size-8"
                      />
                      <span className="min-w-0">
                        <span className="flex items-center gap-1.5 truncate font-medium">
                          {user.name}
                          {isSelf ? (
                            <span className="text-xs text-muted-foreground">(you)</span>
                          ) : null}
                        </span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {user.email}
                        </span>
                      </span>
                    </span>
                  </TableCell>
                  <TableCell>
                    {user.globalRole === GlobalRole.ADMIN ? (
                      <Badge variant="info">Admin</Badge>
                    ) : (
                      <Badge variant="muted">Member</Badge>
                    )}
                    {!user.isActive ? (
                      <Badge variant="destructive" className="ml-1">
                        Deactivated
                      </Badge>
                    ) : null}
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {formatRelative(user.lastActiveAt)}
                  </TableCell>
                  <TableCell className="text-right">
                    <span className="flex justify-end gap-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={isSelf}
                        onClick={() =>
                          setRole.mutate({
                            userId: user.id,
                            globalRole:
                              user.globalRole === GlobalRole.ADMIN
                                ? GlobalRole.MEMBER
                                : GlobalRole.ADMIN,
                          })
                        }
                      >
                        {user.globalRole === GlobalRole.ADMIN
                          ? 'Remove admin'
                          : 'Make admin'}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={isSelf}
                        onClick={() =>
                          setActive.mutate({ userId: user.id, isActive: !user.isActive })
                        }
                      >
                        {user.isActive ? 'Deactivate' : 'Reactivate'}
                      </Button>
                    </span>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

/**
 * Session housekeeping.
 *
 * The one place an admin sees sessions they were never part of, so they can
 * clear out abandoned drafts and test rooms. Deleting is permanent - stories,
 * rounds, votes and participants cascade with the session - so it asks first
 * and names what is about to go.
 *
 * Search runs on the server rather than over the loaded page: the table shows
 * one page at a time, and filtering only what happens to be loaded would
 * quietly hide the session the admin came here to find.
 */
function SessionsTab({ initialSessions }: { initialSessions: AdminSessionsPage }) {
  const queryClient = useQueryClient();
  const [search, setSearch] = React.useState('');
  const term = useDebounced(search.trim(), 250);

  const query = useQuery({
    queryKey: ['admin', 'sessions', term] as const,
    queryFn: () => {
      const params = new URLSearchParams({
        scope: 'all',
        pageSize: String(SESSIONS_PAGE_SIZE),
      });
      if (term) params.set('search', term);
      return api.get<AdminSessionsPage>(`/api/sessions?${params.toString()}`);
    },
    initialData: term === '' ? initialSessions : undefined,
    placeholderData: keepPreviousData,
  });

  const remove = useMutation({
    mutationFn: (session: SessionListItem) => api.delete(`/api/sessions/${session.id}`),
    onSuccess: (_result, session) => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'sessions'] });
      toast.success(`Deleted "${session.name}"`);
    },
    onError: (error: unknown) => {
      toast.error(error instanceof ApiError ? error.message : 'Something went wrong.');
    },
  });

  const sessions = query.data?.items ?? [];
  const total = query.data?.total ?? 0;

  return (
    <Card>
      <CardContent className="space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search by name or code"
            className="max-w-sm"
          />
          <p className="text-sm text-muted-foreground">
            {total > sessions.length
              ? `Showing ${sessions.length} of ${total} sessions`
              : `${total} session${total === 1 ? '' : 's'}`}
          </p>
        </div>

        {sessions.length === 0 ? (
          <EmptyState
            title={term ? 'No sessions match that search' : 'No sessions yet'}
            description={
              term
                ? 'Try a different name or join code.'
                : 'Sessions created anywhere in the app will be listed here.'
            }
          />
        ) : (
          <Table className="min-w-[56rem]">
            <TableHeader>
              <TableRow>
                <TableHead>Session</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Owner</TableHead>
                <TableHead>Created</TableHead>
                <TableHead className="text-right">Stories</TableHead>
                <TableHead className="text-right">People</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sessions.map((session) => (
                <TableRow key={session.id}>
                  <TableCell>
                    <Link
                      href={
                        session.status === 'COMPLETED'
                          ? `/session/${session.code}/summary`
                          : `/session/${session.code}`
                      }
                      className="block min-w-0 hover:underline"
                    >
                      <span className="block truncate font-medium">{session.name}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {session.code}
                        {session.team ? ` · ${session.team.name}` : ''}
                      </span>
                    </Link>
                  </TableCell>
                  <TableCell>
                    <SessionStatusBadge status={session.status} />
                  </TableCell>
                  <TableCell className="text-sm">{session.createdBy.name}</TableCell>
                  <TableCell className="text-sm whitespace-nowrap text-muted-foreground">
                    {formatRelative(session.createdAt)}
                  </TableCell>
                  <TableCell className="text-right text-sm tabular">
                    {session.estimatedCount}/{session.storyCount}
                  </TableCell>
                  <TableCell className="text-right text-sm tabular">
                    {session.participantCount}
                  </TableCell>
                  <TableCell className="text-right">
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={remove.isPending}
                          aria-label={`Delete ${session.name}`}
                        >
                          <Trash2 className="text-destructive" />
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>Delete this session?</AlertDialogTitle>
                          <AlertDialogDescription>
                            &ldquo;{session.name}&rdquo; ({session.code}) and its{' '}
                            {session.storyCount} stor
                            {session.storyCount === 1 ? 'y' : 'ies'}, votes and
                            participants will be permanently removed. This cannot be
                            undone.
                            {session.status === 'ACTIVE' || session.status === 'PAUSED'
                              ? ' This session is running right now - anyone in the room will be dropped out of it.'
                              : ''}
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Cancel</AlertDialogCancel>
                          <AlertDialogAction
                            variant="destructive"
                            onClick={() => remove.mutate(session)}
                          >
                            Delete session
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}

/** Keystrokes are cheap; a request per keystroke is not. */
/**
 * Every connected tracker in the instance.
 *
 * This is the only place a connection somebody else made is visible, and the
 * reason it exists: settings are personal, so without this an admin had no way
 * to find a stale connection belonging to someone who has left. Each row says
 * whose it is, because a bare Jira address is not an answer to "whose token is
 * this" for anyone but the person who recognises the address.
 *
 * Disconnecting is offered here and nowhere else for someone else's - and it
 * is all an admin can do with one. Using it is not: that would push estimates
 * into Jira under their name.
 */
function TrackersTab({
  initialIntegrations,
}: {
  initialIntegrations: AdminIntegrationSummary[];
}) {
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: INTEGRATIONS_KEY,
    queryFn: async () =>
      (
        await api.get<{ integrations: AdminIntegrationSummary[] }>(
          '/api/admin/integrations',
        )
      ).integrations,
    initialData: initialIntegrations,
  });

  const remove = useMutation({
    mutationFn: (integration: AdminIntegrationSummary) =>
      api.delete(`/api/integrations/${integration.id}`),
    onSuccess: (_result, integration) => {
      void queryClient.invalidateQueries({ queryKey: INTEGRATIONS_KEY });
      toast.success(`Disconnected ${integration.name}`);
    },
    onError: (error: unknown) => {
      toast.error(error instanceof ApiError ? error.message : 'Something went wrong.');
    },
  });

  const integrations = query.data ?? [];

  return (
    <Card>
      <CardContent className="space-y-4 p-5">
        {integrations.length === 0 ? (
          <EmptyState
            title="No trackers connected"
            description="Connections people make in their own settings are listed here."
          />
        ) : (
          <Table className="min-w-[52rem]">
            <TableHeader>
              <TableRow>
                <TableHead>Tracker</TableHead>
                <TableHead>Connected by</TableHead>
                <TableHead>Shared with</TableHead>
                <TableHead>Last used</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {integrations.map((integration) => (
                <TableRow key={integration.id}>
                  <TableCell>
                    <span className="block min-w-0">
                      <span className="block truncate font-medium">
                        {integration.name}
                      </span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {integration.accountEmail} ·{' '}
                        {integration.baseUrl.replace(/^https?:\/\//, '')}
                      </span>
                    </span>
                  </TableCell>
                  <TableCell className="text-sm">
                    {integration.ownerName ?? 'Account deleted'}
                    {integration.ownerEmail ? (
                      <span className="block truncate text-xs text-muted-foreground">
                        {integration.ownerEmail}
                      </span>
                    ) : null}
                  </TableCell>
                  <TableCell className="text-sm">
                    {integration.teamName ? (
                      <Badge variant="muted">{integration.teamName}</Badge>
                    ) : (
                      <span className="text-muted-foreground">Nobody else</span>
                    )}
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {integration.lastUsedAt
                      ? formatRelative(integration.lastUsedAt)
                      : 'Never'}
                  </TableCell>
                  <TableCell className="text-right">
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={remove.isPending}
                          aria-label={`Disconnect ${integration.name}`}
                        >
                          <Trash2 className="text-destructive" />
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>Disconnect this tracker?</AlertDialogTitle>
                          <AlertDialogDescription>
                            &ldquo;{integration.name}&rdquo; belongs to{' '}
                            {integration.ownerName ?? 'a deleted account'} and its stored
                            token will be destroyed. Stories already imported stay where
                            they are; importing more and pushing estimates back through
                            this connection stops working, for them as well as for you.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Cancel</AlertDialogCancel>
                          <AlertDialogAction
                            variant="destructive"
                            onClick={() => remove.mutate(integration)}
                          >
                            Disconnect
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}

function useDebounced<T>(value: T, delayMs: number): T {
  const [settled, setSettled] = React.useState(value);

  React.useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);

  return settled;
}

function AuditTab({ entries }: { entries: AuditEntryView[] }) {
  if (entries.length === 0) {
    return (
      <EmptyState
        title="Nothing logged yet"
        description="Significant actions will be recorded here as people use the app."
      />
    );
  }

  return (
    <Card>
      <CardContent className="p-5">
        <Table className="min-w-[42rem]">
          <TableHeader>
            <TableRow>
              <TableHead>When</TableHead>
              <TableHead>Who</TableHead>
              <TableHead>Action</TableHead>
              <TableHead>Entity</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {entries.map((entry) => (
              <TableRow key={entry.id}>
                <TableCell className="text-sm whitespace-nowrap text-muted-foreground">
                  {formatDateTime(entry.createdAt)}
                </TableCell>
                <TableCell className="text-sm">{entry.actorName}</TableCell>
                <TableCell>
                  <code className="rounded bg-muted px-1.5 py-0.5 text-xs">
                    {entry.action}
                  </code>
                </TableCell>
                <TableCell className="text-xs text-muted-foreground">
                  {entry.entityType}
                  {entry.entityId ? ` · ${entry.entityId.slice(0, 8)}` : ''}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
