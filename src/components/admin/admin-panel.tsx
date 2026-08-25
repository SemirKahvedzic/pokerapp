'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as React from 'react';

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

export function AdminPanel({
  initialUsers,
  currentUserId,
  auditLog,
}: {
  initialUsers: PublicUserDto[];
  currentUserId: string;
  auditLog: AuditEntryView[];
}) {
  return (
    <Tabs defaultValue="users">
      <TabsList>
        <TabsTrigger value="users">Users</TabsTrigger>
        <TabsTrigger value="audit">Audit log</TabsTrigger>
      </TabsList>

      <TabsContent value="users">
        <UsersTab initialUsers={initialUsers} currentUserId={currentUserId} />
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

        <Table>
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
        <Table>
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
