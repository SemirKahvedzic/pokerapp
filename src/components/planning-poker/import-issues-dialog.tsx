'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, ExternalLink, Search } from 'lucide-react';
import Link from 'next/link';
import * as React from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from '@/components/ui/toaster';
import { sessionQueryKey } from '@/hooks/use-session-stream';
import type {
  TrackerBoard,
  TrackerIssue,
  TrackerIssueType,
  TrackerProject,
  TrackerSprint,
} from '@/integrations/types';
import { ApiError, api } from '@/lib/api/client';
import type { IntegrationSummary } from '@/lib/services/integration.service';

/**
 * Import issues from a connected tracker.
 *
 * Nothing here mentions Jira by name except the empty state's link: the
 * dialog talks to the generic integration endpoints, so a second provider
 * would appear in the picker without this component changing.
 */
/**
 * A board is a team's slice of a project, and its backlog is the pile a
 * planning session works through - so that is the default once a board is
 * chosen, with the sprints and the whole board a click away.
 */
/** Chosen when the moderator wants every type the project has. */
const ALL_TYPES = '__all__';

const BACKLOG = 'backlog';
const WHOLE_BOARD = 'board';
const sprintScope = (sprintId: string) => `sprint:${sprintId}`;

export function ImportIssuesDialog({ sessionId }: { sessionId: string }) {
  const [open, setOpen] = React.useState(false);
  const [integrationId, setIntegrationId] = React.useState<string | null>(null);
  const [projectKey, setProjectKey] = React.useState<string | null>(null);
  const [boardId, setBoardId] = React.useState<string | null>(null);
  /*
   * One select, one string: "backlog", "board", or "sprint:<id>". A sprint id
   * and a pair of flags would let "the backlog of sprint 42" be typed, which
   * is not a thing.
   */
  const [scope, setScope] = React.useState<string>(BACKLOG);
  /*
   * Off by default, and visible either way.
   *
   * It used to be hardcoded on, which quietly ANDed `"Story Points" IS EMPTY`
   * into every search: pick the active sprint, where most issues already carry
   * points, and the dialog answered "no unestimated issues matched" with no
   * hint that it had filtered anything. Showing everything and marking what
   * already has an estimate is the honest default - re-estimating a story the
   * team disagrees with is a normal reason to open this dialog.
   */
  /*
   * `undefined` means "not chosen yet", which is different from "all types":
   * until the moderator touches this, the default is derived from what the
   * project actually has, and a project without a story-shaped type falls back
   * to everything rather than to an empty list.
   */
  const [chosenType, setChosenType] = React.useState<string | undefined>(undefined);
  const [unestimatedOnly, setUnestimatedOnly] = React.useState(false);
  const [search, setSearch] = React.useState('');
  const [submittedSearch, setSubmittedSearch] = React.useState('');
  const [selected, setSelected] = React.useState<Set<string>>(new Set());

  const queryClient = useQueryClient();

  const integrations = useQuery({
    queryKey: ['integrations'],
    queryFn: async () =>
      (await api.get<{ integrations: IntegrationSummary[] }>('/api/integrations'))
        .integrations,
    enabled: open,
  });

  // Pick the only integration automatically - a one-item dropdown is friction.
  const activeIntegrationId =
    integrationId ??
    (integrations.data?.length === 1 ? (integrations.data[0]?.id ?? null) : null);

  const projects = useQuery({
    queryKey: ['integrations', activeIntegrationId, 'projects'],
    queryFn: async () =>
      (
        await api.get<{ projects: TrackerProject[] }>(
          `/api/integrations/${activeIntegrationId}/projects`,
        )
      ).projects,
    enabled: open && !!activeIntegrationId,
  });

  const boards = useQuery({
    queryKey: ['integrations', activeIntegrationId, 'boards', projectKey],
    queryFn: async () =>
      (
        await api.get<{ boards: TrackerBoard[] }>(
          `/api/integrations/${activeIntegrationId}/boards?projectKey=${encodeURIComponent(
            projectKey ?? '',
          )}`,
        )
      ).boards,
    enabled: open && !!activeIntegrationId && !!projectKey,
  });

  const issueTypes = useQuery({
    queryKey: ['integrations', activeIntegrationId, 'issue-types', projectKey],
    queryFn: async () =>
      (
        await api.get<{ issueTypes: TrackerIssueType[] }>(
          `/api/integrations/${activeIntegrationId}/issue-types?projectKey=${encodeURIComponent(
            projectKey ?? '',
          )}`,
        )
      ).issueTypes,
    enabled: open && !!activeIntegrationId && !!projectKey,
  });

  /*
   * "Story" is what a planning session is usually about, but the name is the
   * instance's to choose - "User Story" and translated names are both
   * ordinary - so it is matched rather than assumed.
   */
  const storyType = issueTypes.data?.find((type) => /\bstory\b/i.test(type.name)) ?? null;
  const issueType = chosenType ?? storyType?.name ?? ALL_TYPES;

  const sprints = useQuery({
    queryKey: ['integrations', activeIntegrationId, 'sprints', boardId],
    queryFn: async () =>
      (
        await api.get<{ sprints: TrackerSprint[] }>(
          `/api/integrations/${activeIntegrationId}/sprints?boardId=${encodeURIComponent(
            boardId ?? '',
          )}`,
        )
      ).sprints,
    enabled: open && !!activeIntegrationId && !!boardId,
  });

  const issues = useQuery({
    queryKey: [
      'integrations',
      activeIntegrationId,
      'issues',
      projectKey,
      boardId,
      boardId ? scope : null,
      issueType,
      unestimatedOnly,
      submittedSearch,
    ],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (unestimatedOnly) params.set('unestimatedOnly', 'true');
      if (issueType !== ALL_TYPES) params.set('issueTypes', issueType);
      if (projectKey) params.set('projectKey', projectKey);
      if (submittedSearch) params.set('query', submittedSearch);
      if (boardId) {
        params.set('boardId', boardId);
        if (scope.startsWith('sprint:')) {
          params.set('scope', 'sprint');
          params.set('sprintId', scope.slice('sprint:'.length));
        } else {
          params.set('scope', scope);
        }
      }
      return (
        await api.get<{ issues: TrackerIssue[] }>(
          `/api/integrations/${activeIntegrationId}/issues?${params.toString()}`,
        )
      ).issues;
    },
    enabled: open && !!activeIntegrationId && !!projectKey,
  });

  const importIssues = useMutation({
    mutationFn: () =>
      api.post<{ imported: number; skipped: number }>(
        `/api/sessions/${sessionId}/import`,
        { integrationId: activeIntegrationId, issueKeys: [...selected] },
      ),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: sessionQueryKey(sessionId) });
      setSelected(new Set());
      setOpen(false);
      toast.success(
        `Imported ${result.imported} ${result.imported === 1 ? 'story' : 'stories'}`,
        result.skipped > 0
          ? { description: `${result.skipped} were already in this session.` }
          : undefined,
      );
    },
    onError: (error: unknown) => {
      toast.error(error instanceof ApiError ? error.message : 'The import failed.');
    },
  });

  const toggle = (key: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const hasIntegrations = (integrations.data?.length ?? 0) > 0;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <Download />
          Import
        </Button>
      </DialogTrigger>

      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Import issues</DialogTitle>
          <DialogDescription>
            Bring issues from your tracker into this session&apos;s backlog.
          </DialogDescription>
        </DialogHeader>

        {integrations.isLoading ? (
          <Skeleton className="h-40 w-full" />
        ) : !hasIntegrations ? (
          <EmptyState
            title="No tracker connected"
            description="Connect Jira in settings, then come back to import issues."
            action={
              <Button asChild variant="outline">
                <Link href="/settings/integrations">Connect a tracker</Link>
              </Button>
            }
          />
        ) : (
          <div className="space-y-4">
            {/*
              The single-column case needs the explicit minmax too: a bare
              `grid` gets an `auto` column that sizes to the longest project
              name and would push this row wider than the dialog. The `sm`
              two-column track is already minmax(0,1fr).
            */}
            <div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2">
              {(integrations.data?.length ?? 0) > 1 ? (
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="import-integration">Tracker</Label>
                  <Select
                    value={activeIntegrationId ?? ''}
                    onValueChange={(value) => {
                      setIntegrationId(value);
                      setProjectKey(null);
                      setBoardId(null);
                      setScope(BACKLOG);
                      setChosenType(undefined);
                    }}
                  >
                    <SelectTrigger id="import-integration">
                      <SelectValue placeholder="Choose a tracker" />
                    </SelectTrigger>
                    <SelectContent>
                      {(integrations.data ?? []).map((integration) => (
                        <SelectItem key={integration.id} value={integration.id}>
                          {/*
                            Two connections to the same site are both called
                            "Jira" as often as not. The account is what tells
                            them apart, and whose issues you are about to see.
                          */}
                          {integration.name} · {integration.accountEmail}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ) : null}

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="import-project">Project</Label>
                <Select
                  value={projectKey ?? ''}
                  onValueChange={(value) => {
                    setProjectKey(value);
                    setBoardId(null);
                    setScope(BACKLOG);
                    // Another project, another set of types to choose from.
                    setChosenType(undefined);
                  }}
                  disabled={projects.isLoading || !activeIntegrationId}
                >
                  <SelectTrigger id="import-project">
                    <SelectValue placeholder="Choose a project" />
                  </SelectTrigger>
                  <SelectContent>
                    {(projects.data ?? []).map((project) => (
                      <SelectItem key={project.id} value={project.key}>
                        {project.key} · {project.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Hidden until a project is chosen, and for a tracker that has
                  no types to report. */}
              {(issueTypes.data?.length ?? 0) > 0 ? (
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="import-type">Issue type</Label>
                  <Select value={issueType} onValueChange={setChosenType}>
                    <SelectTrigger id="import-type">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(issueTypes.data ?? []).map((type) => (
                        <SelectItem key={type.id} value={type.name}>
                          {type.name}
                        </SelectItem>
                      ))}
                      <SelectItem value={ALL_TYPES}>All types</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              ) : null}

              {/*
                Only when the tracker has boards to offer. A project with one
                board does not need the row either - it says nothing the
                project has not already said.
              */}
              {(boards.data?.length ?? 0) > 1 ? (
                <>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="import-board">Board</Label>
                    <Select
                      value={boardId ?? ''}
                      onValueChange={(value) => {
                        setBoardId(value);
                        setScope(BACKLOG);
                      }}
                    >
                      <SelectTrigger id="import-board">
                        <SelectValue placeholder="All boards" />
                      </SelectTrigger>
                      <SelectContent>
                        {(boards.data ?? []).map((board) => (
                          <SelectItem key={board.id} value={board.id}>
                            {board.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="import-scope">Scope</Label>
                    <Select
                      value={scope}
                      onValueChange={setScope}
                      disabled={!boardId || sprints.isLoading}
                    >
                      <SelectTrigger id="import-scope">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={BACKLOG}>Backlog</SelectItem>
                        {(sprints.data ?? []).map((sprint) => (
                          <SelectItem key={sprint.id} value={sprintScope(sprint.id)}>
                            {sprint.name}
                            {sprint.state === 'active' ? ' (active)' : ''}
                          </SelectItem>
                        ))}
                        <SelectItem value={WHOLE_BOARD}>
                          Everything on the board
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </>
              ) : null}
            </div>

            <form
              className="flex gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                setSubmittedSearch(search);
              }}
            >
              <div className="relative flex-1">
                <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search issues"
                  className="pl-8"
                  disabled={!projectKey}
                />
              </div>
              <Button type="submit" variant="outline" disabled={!projectKey}>
                Search
              </Button>
            </form>

            <label className="flex cursor-pointer items-center gap-2 text-sm text-muted-foreground">
              <input
                type="checkbox"
                checked={unestimatedOnly}
                onChange={(event) => setUnestimatedOnly(event.target.checked)}
                className="size-4 rounded border-input accent-[var(--color-primary)]"
              />
              Only issues without an estimate
              {/*
                The one filter that stays on regardless, said out loud rather
                than left to be discovered by an empty list.
              */}
              <span className="ml-auto text-xs">
                Sub-tasks and finished issues are never listed
              </span>
            </label>

            <div className="max-h-72 overflow-y-auto rounded-lg border border-border">
              {!projectKey ? (
                <p className="p-6 text-center text-sm text-muted-foreground">
                  Choose a project to see its issues.
                </p>
              ) : issues.isLoading ? (
                <div className="space-y-2 p-3">
                  {Array.from({ length: 4 }).map((_, index) => (
                    <Skeleton key={index} className="h-10 w-full" />
                  ))}
                </div>
              ) : (issues.data?.length ?? 0) === 0 ? (
                <p className="p-6 text-center text-sm text-muted-foreground">
                  {unestimatedOnly
                    ? 'Nothing here is without an estimate. Untick the filter to see the rest.'
                    : 'No issues matched.'}
                </p>
              ) : (
                <ul className="divide-y divide-border">
                  {(issues.data ?? []).map((issue) => (
                    <li key={issue.key}>
                      <label className="flex cursor-pointer items-start gap-3 p-3 hover:bg-muted">
                        <input
                          type="checkbox"
                          checked={selected.has(issue.key)}
                          onChange={() => toggle(issue.key)}
                          className="mt-0.5 size-5 shrink-0 rounded border-input accent-[var(--color-primary)] sm:mt-1 sm:size-4"
                        />
                        <span className="min-w-0 flex-1">
                          {/*
                            One line, not a wrapping one: the key and the status
                            are short and fixed, so letting the title take the
                            slack and ellipsize keeps every row the same height
                            instead of stacking into three.
                          */}
                          <span className="flex items-center gap-2">
                            <span className="shrink-0 font-mono text-xs text-muted-foreground">
                              {issue.key}
                            </span>
                            <span className="min-w-0 flex-1 truncate text-sm font-medium">
                              {issue.title}
                            </span>
                            <Badge variant="muted" className="shrink-0 text-[10px]">
                              {issue.status}
                            </Badge>
                            {/*
                              Now that estimated issues are listed, the ones
                              that already carry points say so - importing one
                              to re-estimate it is a choice, not an accident.
                            */}
                            {issue.existingEstimate !== null ? (
                              <Badge variant="outline" className="shrink-0 text-[10px]">
                                {issue.existingEstimate} pts
                              </Badge>
                            ) : null}
                          </span>
                          {issue.description ? (
                            // No `block` here: line-clamp needs its own
                            // display (-webkit-box) and a display utility
                            // alongside it silently wins, leaving the clamp
                            // set but inert and the row as tall as the whole
                            // description. Tracker descriptions also arrive as
                            // prose with the odd bare URL in them, and without
                            // break-words one of those is a single unbreakable
                            // word that fills the clamp with half a link.
                            <span className="mt-0.5 line-clamp-2 text-xs break-words text-muted-foreground">
                              {issue.description}
                            </span>
                          ) : null}
                        </span>
                        <a
                          href={issue.url}
                          target="_blank"
                          rel="noreferrer noopener"
                          onClick={(event) => event.stopPropagation()}
                          className="shrink-0 text-muted-foreground hover:text-foreground"
                          aria-label={`Open ${issue.key} in the tracker`}
                        >
                          <ExternalLink className="size-3.5" />
                        </a>
                      </label>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}

        {hasIntegrations ? (
          <DialogFooter>
            <span className="mr-auto self-center text-sm text-muted-foreground">
              {selected.size} selected
            </span>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => importIssues.mutate()}
              loading={importIssues.isPending}
              disabled={selected.size === 0}
            >
              Import {selected.size > 0 ? selected.size : ''}
            </Button>
          </DialogFooter>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
