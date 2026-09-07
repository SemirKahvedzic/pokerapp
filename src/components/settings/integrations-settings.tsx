'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, ExternalLink, Plug, Trash2 } from 'lucide-react';
import * as React from 'react';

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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { toast } from '@/components/ui/toaster';
import { IntegrationProvider } from '@/generated/prisma/enums';
import { ApiError, api } from '@/lib/api/client';
import { formatRelative } from '@/lib/format';
import type { IntegrationSummary } from '@/lib/services/integration.service';

const KEY = ['integrations'] as const;

export function IntegrationsSettings({
  initialIntegrations,
  teams,
}: {
  initialIntegrations: IntegrationSummary[];
  teams: ReadonlyArray<{ id: string; name: string }>;
}) {
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: KEY,
    queryFn: async () =>
      (await api.get<{ integrations: IntegrationSummary[] }>('/api/integrations'))
        .integrations,
    initialData: initialIntegrations,
  });

  const disconnect = useMutation({
    mutationFn: (id: string) => api.delete(`/api/integrations/${id}`),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: KEY });
      toast.success('Tracker disconnected');
    },
    onError: (error: unknown) => {
      toast.error(error instanceof ApiError ? error.message : 'Could not disconnect.');
    },
  });

  const integrations = query.data;

  return (
    <div className="space-y-4">
      {integrations.length > 0 ? (
        <div className="flex justify-end">
          <ConnectJiraDialog teams={teams} />
        </div>
      ) : null}

      {integrations.length === 0 ? (
        <EmptyState
          icon={Plug}
          title="No tracker connected"
          description="Connect Jira to import issues into a session and push story points back when the team agrees."
          action={<ConnectJiraDialog teams={teams} />}
        />
      ) : (
        <ul className="space-y-3">
          {integrations.map((integration) => (
            <li key={integration.id}>
              <Card>
                <CardContent className="flex flex-wrap items-center gap-4 p-5">
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 font-medium">
                      {integration.name}
                      <Badge variant="muted">{integration.provider}</Badge>
                      {integration.isActive ? (
                        <Badge variant="success" className="gap-1">
                          <CheckCircle2 className="size-3" />
                          Connected
                        </Badge>
                      ) : null}
                    </p>
                    <p className="mt-0.5 truncate text-sm text-muted-foreground">
                      {integration.accountEmail} ·{' '}
                      <a
                        href={integration.baseUrl}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="inline-flex items-center gap-1 hover:underline"
                      >
                        {integration.baseUrl.replace(/^https?:\/\//, '')}
                        <ExternalLink className="size-3" />
                      </a>
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Token {integration.tokenHint}
                      {integration.lastUsedAt
                        ? ` · last used ${formatRelative(integration.lastUsedAt)}`
                        : ' · not used yet'}
                    </p>
                  </div>

                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => disconnect.mutate(integration.id)}
                    disabled={disconnect.isPending}
                  >
                    <Trash2 className="text-destructive" />
                    Disconnect
                  </Button>
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Creating a Jira API token</CardTitle>
          <CardDescription>
            In Jira, open Account settings → Security → Create and manage API tokens. Use
            the email address of the Jira account together with the token. The token is
            encrypted before it is stored and is never shown again.
          </CardDescription>
        </CardHeader>
      </Card>
    </div>
  );
}

function ConnectJiraDialog({
  teams,
}: {
  teams: ReadonlyArray<{ id: string; name: string }>;
}) {
  const [open, setOpen] = React.useState(false);
  const [form, setForm] = React.useState({
    name: 'Jira',
    baseUrl: '',
    accountEmail: '',
    apiToken: '',
    teamId: teams[0]?.id ?? '',
  });
  const queryClient = useQueryClient();

  const connect = useMutation({
    mutationFn: () =>
      api.post('/api/integrations', {
        provider: IntegrationProvider.JIRA,
        name: form.name,
        baseUrl: form.baseUrl,
        accountEmail: form.accountEmail,
        apiToken: form.apiToken,
        teamId: form.teamId || null,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: KEY });
      setForm((current) => ({ ...current, apiToken: '' }));
      setOpen(false);
      toast.success('Jira connected');
    },
    onError: (error: unknown) => {
      // The service verifies the credentials before storing them, so this
      // message is usually the real reason rather than a generic failure.
      toast.error(
        error instanceof ApiError ? error.message : 'Could not connect to Jira.',
      );
    },
  });

  const update =
    (key: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement>) =>
      setForm((current) => ({ ...current, [key]: event.target.value }));

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <Plug />
          Connect Jira
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Connect Jira</DialogTitle>
          <DialogDescription>
            We check these credentials before saving them, so you find out now rather than
            in front of the team.
          </DialogDescription>
        </DialogHeader>

        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            connect.mutate();
          }}
        >
          <div className="space-y-2">
            <Label htmlFor="jira-name">Display name</Label>
            <Input id="jira-name" value={form.name} onChange={update('name')} required />
          </div>

          <div className="space-y-2">
            <Label htmlFor="jira-url">Jira site URL</Label>
            <Input
              id="jira-url"
              type="url"
              placeholder="https://your-company.atlassian.net"
              value={form.baseUrl}
              onChange={update('baseUrl')}
              required
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="jira-email">Jira account email</Label>
            <Input
              id="jira-email"
              type="email"
              value={form.accountEmail}
              onChange={update('accountEmail')}
              required
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="jira-token">API token</Label>
            <Input
              id="jira-token"
              type="password"
              autoComplete="off"
              value={form.apiToken}
              onChange={update('apiToken')}
              required
            />
          </div>

          {teams.length > 0 ? (
            <div className="flex flex-col gap-2">
              <Label htmlFor="jira-team">Available to</Label>
              <Select
                value={form.teamId || 'none'}
                onValueChange={(value) =>
                  setForm((current) => ({
                    ...current,
                    teamId: value === 'none' ? '' : value,
                  }))
                }
              >
                <SelectTrigger id="jira-team">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Everyone (organisation-wide)</SelectItem>
                  {teams.map((team) => (
                    <SelectItem key={team.id} value={team.id}>
                      {team.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={connect.isPending}>
              Connect
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
