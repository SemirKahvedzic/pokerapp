'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  Copy,
  Crown,
  Mail,
  MoreHorizontal,
  Plus,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import * as React from 'react';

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
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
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
import type { TeamDto, TeamInviteDto } from '@/lib/services/team.service';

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
    /*
     * A grid item sizes its track to its own content unless told otherwise,
     * and a member row is full of text that must not wrap. Without `min-w-0`
     * that content minimum - some 465px - becomes the width of the page, and
     * a phone scrolls sideways to reach the end of every card.
     */
    <Card className="min-w-0">
      <CardHeader>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <CardTitle className="truncate">{team.name}</CardTitle>
            <CardDescription className="mt-1">
              {team.memberCount} member{team.memberCount === 1 ? '' : 's'} ·{' '}
              {team.sessionCount} session{team.sessionCount === 1 ? '' : 's'}
            </CardDescription>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {team.viewerCanManage ? <AddMemberDialog team={team} /> : null}
            {team.viewerCanDelete ? <DeleteTeamDialog team={team} /> : null}
          </div>
        </div>
        {team.description ? (
          <p className="mt-2 text-sm text-muted-foreground">{team.description}</p>
        ) : null}
      </CardHeader>

      <CardContent>
        {team.members.length === 0 ? (
          <p className="px-1 py-1.5 text-sm text-muted-foreground">
            Nobody is in this team yet.
          </p>
        ) : null}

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
                <p className="flex items-center gap-1.5 text-sm font-medium">
                  <span className="min-w-0 truncate">{member.user.name}</span>
                  {member.user.id === currentUserId ? (
                    <span className="shrink-0 text-xs text-muted-foreground">(you)</span>
                  ) : null}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {member.user.email}
                </p>
              </div>

              {member.role === TeamRole.LEAD ? (
                <Badge variant="warning" className="gap-1">
                  <Crown className="size-3" />
                  {/* The word costs ~30px, and on a 320px screen that is the
                      difference between a readable name and three letters. The
                      crown carries it there; the label is still announced. */}
                  <span className="max-sm:sr-only">Lead</span>
                </Badge>
              ) : null}

              {team.viewerCanManage ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="shrink-0"
                      aria-label={`Actions for ${member.user.name}`}
                    >
                      <MoreHorizontal />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem
                      onSelect={() =>
                        changeRole.mutate({
                          userId: member.user.id,
                          role:
                            member.role === TeamRole.LEAD
                              ? TeamRole.MEMBER
                              : TeamRole.LEAD,
                        })
                      }
                    >
                      <Crown />
                      {member.role === TeamRole.LEAD ? 'Demote to member' : 'Make lead'}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      variant="destructive"
                      onSelect={() => removeMember.mutate(member.user.id)}
                    >
                      <Trash2 />
                      Remove from team
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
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

/**
 * Deleting a team belongs to whoever created it, and to an admin. A lead of
 * a team they did not create can run it - add and remove its people - but
 * cannot delete it out from under them.
 *
 * An empty team deletes like any other: there is no lead left to ask, and
 * its creator keeps seeing it precisely so it can be cleared away.
 */
/**
 * Inviting someone who has no account yet.
 *
 * It lives at the foot of the search, because that is where the question
 * arises: you look for a colleague, they are not there, and this is the
 * answer. The link carries a signed team id and an expiry rather than a row
 * in a table, so there is nothing to revoke - which is why it is worth
 * saying on screen how long it lasts.
 */
function InviteByLink({ team }: { team: TeamDto }) {
  const [copied, setCopied] = React.useState(false);

  const invite = useMutation({
    mutationFn: () => api.post<TeamInviteDto>(`/api/teams/${team.id}/invite`),
    onError: (error: unknown) => {
      toast.error(
        error instanceof ApiError ? error.message : 'Could not create an invite link.',
      );
    },
  });

  const url = invite.data ? `${window.location.origin}${invite.data.path}` : null;

  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('Your browser would not let us copy. Select the link instead.');
    }
  };

  return (
    <div className="space-y-3 border-t border-border pt-4">
      <div>
        <p className="text-sm font-medium">Not on Roarington Poker yet?</p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Send them a link. Whoever opens it can create an account and lands in this team.
          It stops working after seven days.
        </p>
      </div>

      {url === null ? (
        <Button
          variant="outline"
          className="w-full"
          loading={invite.isPending}
          onClick={() => invite.mutate()}
        >
          <Mail />
          Create an invite link
        </Button>
      ) : (
        <div className="space-y-2">
          <Input readOnly value={url} onFocus={(event) => event.target.select()} />
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              className="flex-1"
              onClick={() => void copy(url)}
            >
              {copied ? <Check /> : <Copy />}
              {copied ? 'Copied' : 'Copy link'}
            </Button>
            <Button asChild variant="outline" className="flex-1">
              {/*
               * `mailto:` opens the sender's own mail client with the message
               * written. The app sends no email itself - and an invite that
               * arrives from a colleague's real address gets opened, where one
               * from a no-reply address gets filtered.
               */}
              <a
                href={`mailto:?subject=${encodeURIComponent(
                  `Join ${team.name} on Roarington Poker`,
                )}&body=${encodeURIComponent(
                  `You have been invited to join ${team.name} for planning sessions.\n\n${url}\n\nThe link works for seven days.`,
                )}`}
              >
                <Mail />
                Email it
              </a>
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function DeleteTeamDialog({ team }: { team: TeamDto }) {
  const queryClient = useQueryClient();

  const remove = useMutation({
    mutationFn: () => api.delete(`/api/teams/${team.id}`),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: TEAMS_KEY });
      toast.success('Team deleted');
    },
    onError: (error: unknown) => {
      toast.error(
        error instanceof ApiError ? error.message : 'Could not delete the team.',
      );
    },
  });

  // Sessions outlive their team - the foreign key is ON DELETE SET NULL -
  // and saying so is the difference between a confident click and a support
  // question about lost history.
  const forMembers =
    team.memberCount > 0
      ? ` for its ${team.memberCount} member${team.memberCount === 1 ? '' : 's'}`
      : '';
  const keptSessions =
    team.sessionCount > 0
      ? ` Its ${team.sessionCount} session${team.sessionCount === 1 ? '' : 's'} are` +
        ' kept, and stay in history with no team attached.'
      : '';

  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          className="shrink-0"
          disabled={remove.isPending}
          aria-label={`Delete ${team.name}`}
        >
          <Trash2 className="text-destructive" />
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete this team?</AlertDialogTitle>
          <AlertDialogDescription>
            {`“${team.name}” will be permanently removed${forMembers}.` +
              `${keptSessions} This cannot be undone.`}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => remove.mutate()}>
            Delete team
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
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

        <InviteByLink team={team} />
      </DialogContent>
    </Dialog>
  );
}
