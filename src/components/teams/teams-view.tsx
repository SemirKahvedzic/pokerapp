'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Crown, Plus, Trash2, UserPlus, Users } from 'lucide-react';
import * as React from 'react';

import { UserAvatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/components/ui/toaster';
import { TeamRole } from '@/generated/prisma/enums';
import { ApiError, api } from '@/lib/api/client';
import type { TeamDto } from '@/lib/services/team.service';

const TEAMS_KEY = ['teams'] as const;

export function TeamsView({
  initialTeams,
  currentUserId,
}: {
  initialTeams: TeamDto[];
  currentUserId: string;
}) {
  const query = useQuery({
    queryKey: TEAMS_KEY,
    queryFn: async () => (await api.get<{ teams: TeamDto[] }>('/api/teams')).teams,
    initialData: initialTeams,
  });

  const teams = query.data;

  return (
    <div className="space-y-4">
      {/* The empty state carries its own call to action, so the toolbar
          button would be a second identical control on the same screen. */}
      {teams.length > 0 ? (
        <div className="flex justify-end">
          <CreateTeamDialog />
        </div>
      ) : null}

      {teams.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No teams yet"
          description="Create a team to start planning together."
          action={<CreateTeamDialog />}
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {teams.map((team) => (
            <TeamCard key={team.id} team={team} currentUserId={currentUserId} />
          ))}
        </div>
      )}
    </div>
  );
}

function TeamCard({ team, currentUserId }: { team: TeamDto; currentUserId: string }) {
  const queryClient = useQueryClient();

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: TEAMS_KEY });
  };

  const onError = (error: unknown) => {
    toast.error(error instanceof ApiError ? error.message : 'Something went wrong.');
  };

  const removeMember = useMutation({
    mutationFn: (userId: string) => api.delete(`/api/teams/${team.id}/members/${userId}`),
    onSuccess: () => {
      invalidate();
      toast.success('Member removed');
    },
    onError,
  });

  const changeRole = useMutation({
    mutationFn: ({ userId, role }: { userId: string; role: TeamRole }) =>
      api.patch(`/api/teams/${team.id}/members/${userId}`, { role }),
    onSuccess: () => {
      invalidate();
      toast.success('Role updated');
    },
    onError,
  });

  return (
    <Card>
      <CardHeader>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <CardTitle className="truncate">{team.name}</CardTitle>
            <CardDescription className="mt-1">
              {team.memberCount} member{team.memberCount === 1 ? '' : 's'} ·{' '}
              {team.sessionCount} session{team.sessionCount === 1 ? '' : 's'}
            </CardDescription>
          </div>
          {team.viewerCanManage ? <AddMemberDialog team={team} /> : null}
        </div>
        {team.description ? (
          <p className="mt-2 text-sm text-muted-foreground">{team.description}</p>
        ) : null}
      </CardHeader>

      <CardContent>
        <ul className="space-y-1">
          {team.members.map((member) => (
            <li
              key={member.id}
              className="flex items-center gap-3 rounded-lg px-1 py-1.5"
            >
              <UserAvatar
                name={member.user.name}
                image={member.user.image}
                className="size-8"
              />
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 truncate text-sm font-medium">
                  {member.user.name}
                  {member.user.id === currentUserId ? (
                    <span className="text-xs text-muted-foreground">(you)</span>
                  ) : null}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {member.user.email}
                </p>
              </div>

              {member.role === TeamRole.LEAD ? (
                <Badge variant="warning" className="gap-1">
                  <Crown className="size-3" />
                  Lead
                </Badge>
              ) : null}

              {team.viewerCanManage ? (
                <div className="flex shrink-0 gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="px-2 sm:px-3"
                    onClick={() =>
                      changeRole.mutate({
                        userId: member.user.id,
                        role:
                          member.role === TeamRole.LEAD ? TeamRole.MEMBER : TeamRole.LEAD,
                      })
                    }
                  >
                    {member.role === TeamRole.LEAD ? 'Demote' : 'Make lead'}
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Remove ${member.user.name}`}
                    onClick={() => removeMember.mutate(member.user.id)}
                  >
                    <Trash2 className="text-destructive" />
                  </Button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

function CreateTeamDialog() {
  const [open, setOpen] = React.useState(false);
  const [name, setName] = React.useState('');
  const [description, setDescription] = React.useState('');
  const queryClient = useQueryClient();

  const mutation = useMutation({
    mutationFn: () =>
      api.post('/api/teams', {
        name,
        description: description.trim() || null,
        memberIds: [],
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: TEAMS_KEY });
      setName('');
      setDescription('');
      setOpen(false);
      toast.success('Team created');
    },
    onError: (error: unknown) => {
      toast.error(
        error instanceof ApiError ? error.message : 'Could not create the team.',
      );
    },
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <Plus />
          New team
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Create a team</DialogTitle>
          <DialogDescription>
            You will be its lead, and can add members straight away.
          </DialogDescription>
        </DialogHeader>

        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            mutation.mutate();
          }}
        >
          <div className="space-y-2">
            <Label htmlFor="team-name">Team name</Label>
            <Input
              id="team-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Product Engineering"
              required
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="team-description">Description</Label>
            <Textarea
              id="team-description"
              rows={3}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="What does this team work on?"
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              loading={mutation.isPending}
              disabled={name.trim().length < 2}
            >
              Create team
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AddMemberDialog({ team }: { team: TeamDto }) {
  const [open, setOpen] = React.useState(false);
  const [search, setSearch] = React.useState('');
  const queryClient = useQueryClient();

  const directory = useQuery({
    queryKey: ['users', 'search', search],
    queryFn: async () =>
      (
        await api.get<{
          users: Array<{
            id: string;
            name: string;
            email: string | null;
            image: string | null;
          }>;
        }>(`/api/users/search?q=${encodeURIComponent(search)}`)
      ).users,
    enabled: open,
  });

  const addMember = useMutation({
    mutationFn: (userId: string) =>
      api.post(`/api/teams/${team.id}/members`, { userId, role: TeamRole.MEMBER }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: TEAMS_KEY });
      toast.success('Member added');
    },
    onError: (error: unknown) => {
      toast.error(
        error instanceof ApiError ? error.message : 'Could not add that person.',
      );
    },
  });

  const existingIds = new Set(team.members.map((member) => member.user.id));

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <UserPlus />
          Add
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add someone to {team.name}</DialogTitle>
          <DialogDescription>Search for a colleague by name or email.</DialogDescription>
        </DialogHeader>

        <Input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search people"
          autoFocus
        />

        <ul className="max-h-72 space-y-1 overflow-y-auto">
          {(directory.data ?? []).map((user) => {
            const already = existingIds.has(user.id);
            return (
              <li
                key={user.id}
                className="flex items-center gap-3 rounded-lg px-1 py-1.5"
              >
                <UserAvatar name={user.name} image={user.image} className="size-8" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{user.name}</p>
                  <p className="truncate text-xs text-muted-foreground">{user.email}</p>
                </div>
                <Button
                  size="sm"
                  variant={already ? 'ghost' : 'outline'}
                  disabled={already || addMember.isPending}
                  onClick={() => addMember.mutate(user.id)}
                >
                  {already ? 'In team' : 'Add'}
                </Button>
              </li>
            );
          })}
          {directory.isFetched && (directory.data ?? []).length === 0 ? (
            <li className="py-6 text-center text-sm text-muted-foreground">
              Nobody matched that search.
            </li>
          ) : null}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
