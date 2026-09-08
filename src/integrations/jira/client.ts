import { StoryPriority } from '@/generated/prisma/enums';

import {
  IntegrationError,
  type IssueSearchOptions,
  type IssueTrackerProvider,
  type TrackerBoard,
  type TrackerCredentials,
  type TrackerIssue,
  type TrackerIssueType,
  type TrackerProject,
  type TrackerSprint,
} from '../types';
import { adfToPlainText, mapJiraPriority, storyPointsFieldOf } from './mapper';
import { issueRequest } from './query';

/**
 * Jira Cloud REST v3 client.
 *
 * Authenticates with an API token over HTTP Basic, which is what Atlassian
 * documents for server-to-server access. The token is decrypted immediately
 * before the call and never leaves this module.
 */

const REQUEST_TIMEOUT_MS = 15_000;
const DEFAULT_LIMIT = 50;

interface JiraProject {
  id: string;
  key: string;
  name: string;
  avatarUrls?: Record<string, string>;
}

interface JiraIssue {
  id: string;
  key: string;
  fields: Record<string, unknown>;
}

interface JiraBoard {
  id: number;
  name: string;
  type?: string;
}

interface JiraSprint {
  id: number;
  name: string;
  state?: string;
}

export class JiraClient implements IssueTrackerProvider {
  readonly provider = 'JIRA' as const;

  private readonly baseUrl: string;
  private readonly authorization: string;
  /** Story points live in a per-instance custom field; discovered on demand. */
  private storyPointsField: string | null = null;

  constructor(credentials: TrackerCredentials) {
    this.baseUrl = credentials.baseUrl.replace(/\/+$/, '');
    this.authorization = `Basic ${Buffer.from(
      `${credentials.accountEmail}:${credentials.apiToken}`,
    ).toString('base64')}`;
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}${path}`, {
        ...init,
        headers: {
          Authorization: this.authorization,
          Accept: 'application/json',
          ...(init.body ? { 'Content-Type': 'application/json' } : {}),
          ...init.headers,
        },
        signal: controller.signal,
        cache: 'no-store',
      });
    } catch (cause) {
      throw new IntegrationError(
        'We could not reach Jira. Check the site URL and try again.',
        502,
        { cause },
      );
    } finally {
      clearTimeout(timeout);
    }

    if (response.status === 401 || response.status === 403) {
      throw new IntegrationError(
        'Jira rejected these credentials. Check the email address and API token.',
        401,
      );
    }
    if (response.status === 404) {
      throw new IntegrationError('Jira could not find that project or issue.', 404);
    }
    // Kept distinguishable from a general failure: asking a kanban board for
    // its sprints is a 400, and that is an answer rather than an error.
    if (response.status === 400) {
      console.error('Jira rejected a request', await safeText(response));
      throw new IntegrationError('Jira rejected that request.', 400);
    }
    if (!response.ok) {
      // The upstream body can contain internal detail, so it is logged rather
      // than forwarded.
      console.error('Jira request failed', response.status, await safeText(response));
      throw new IntegrationError('Jira returned an unexpected error.', 502);
    }

    if (response.status === 204) return undefined as T;
    return (await response.json()) as T;
  }

  async verify(): Promise<{ accountName: string }> {
    const me = await this.request<{ displayName?: string }>('/rest/api/3/myself');
    return { accountName: me.displayName ?? 'Unknown account' };
  }

  async listProjects(): Promise<TrackerProject[]> {
    const page = await this.request<{ values: JiraProject[] }>(
      '/rest/api/3/project/search?maxResults=100&orderBy=name',
    );

    return page.values.map((project) => ({
      id: project.id,
      key: project.key,
      name: project.name,
      avatarUrl: project.avatarUrls?.['24x24'] ?? null,
    }));
  }

  /**
   * The boards of a project, or of the whole instance when no key is given.
   *
   * Boards live in the Agile API, not REST v3, and this is the only way to
   * tell one team's slice of a project from another's.
   */
  async listBoards(projectKey?: string): Promise<TrackerBoard[]> {
    const params = new URLSearchParams({ maxResults: '50' });
    if (projectKey) params.set('projectKeyOrId', projectKey);

    const page = await this.request<{ values: JiraBoard[] }>(
      `/rest/agile/1.0/board?${params.toString()}`,
    );

    return page.values.map((board) => ({
      id: String(board.id),
      name: board.name,
      type: board.type ?? 'scrum',
    }));
  }

  /**
   * The sprints worth planning on one board: the current one and what is
   * queued behind it. Closed sprints are excluded - nobody estimates those.
   *
   * A kanban board has no sprints and Jira answers 400 rather than an empty
   * list, which is a shape, not a failure: the caller gets `[]` and the UI
   * offers the board and its backlog instead.
   */
  async listSprints(boardId: string): Promise<TrackerSprint[]> {
    try {
      const page = await this.request<{ values: JiraSprint[] }>(
        `/rest/agile/1.0/board/${encodeURIComponent(boardId)}/sprint` +
          '?state=active,future&maxResults=50',
      );

      return page.values.map((sprint) => ({
        id: String(sprint.id),
        name: sprint.name,
        state: sprint.state === 'active' ? 'active' : 'future',
      }));
    } catch (error) {
      if (error instanceof IntegrationError && error.status === 400) return [];
      throw error;
    }
  }

  /**
   * The issue types of one project.
   *
   * Read from the project rather than the instance-wide list: a team-managed
   * project has its own types, and offering a moderator a type their project
   * cannot hold would return nothing with no explanation.
   */
  async listIssueTypes(projectKey: string): Promise<TrackerIssueType[]> {
    const project = await this.request<{
      issueTypes?: Array<{ id: string; name: string; subtask?: boolean }>;
    }>(`/rest/api/3/project/${encodeURIComponent(projectKey)}`);

    return (project.issueTypes ?? []).map((type) => ({
      id: type.id,
      name: type.name,
      subtask: type.subtask ?? false,
    }));
  }

  /** Discover the custom field that holds story points on this instance. */
  private async resolveStoryPointsField(): Promise<string | null> {
    if (this.storyPointsField) return this.storyPointsField;

    const fields =
      await this.request<Array<{ id: string; name: string }>>('/rest/api/3/field');
    this.storyPointsField = storyPointsFieldOf(fields);
    return this.storyPointsField;
  }

  async searchIssues(options: IssueSearchOptions): Promise<TrackerIssue[]> {
    const pointsField = await this.resolveStoryPointsField();

    const request = issueRequest(
      options,
      pointsField,
      [
        'summary',
        'description',
        'priority',
        'labels',
        'assignee',
        'status',
        ...(pointsField ? [pointsField] : []),
      ],
      Math.min(options.limit ?? DEFAULT_LIMIT, 100),
    );

    const result = await this.request<{ issues: JiraIssue[] }>(request.path, {
      method: request.method,
      ...(request.body ? { body: request.body } : {}),
    });

    return result.issues.map((issue) => this.toTrackerIssue(issue, pointsField));
  }

  private toTrackerIssue(issue: JiraIssue, pointsField: string | null): TrackerIssue {
    const fields = issue.fields;

    const assignee = fields['assignee'] as { displayName?: string } | null | undefined;
    const status = fields['status'] as { name?: string } | undefined;
    const priority = fields['priority'] as { name?: string } | null | undefined;
    const rawPoints = pointsField ? fields[pointsField] : null;

    return {
      id: issue.id,
      key: issue.key,
      title: String(fields['summary'] ?? issue.key),
      // Jira returns rich text as an Atlassian Document Format tree; the
      // planning room only needs something a human can read.
      description: adfToPlainText(fields['description']),
      priority: priority?.name ? mapJiraPriority(priority.name) : StoryPriority.MEDIUM,
      labels: Array.isArray(fields['labels']) ? (fields['labels'] as string[]) : [],
      assigneeName: assignee?.displayName ?? null,
      status: status?.name ?? 'Unknown',
      url: `${this.baseUrl}/browse/${issue.key}`,
      existingEstimate: typeof rawPoints === 'number' ? rawPoints : null,
    };
  }

  async pushEstimate(issueKey: string, storyPoints: number): Promise<void> {
    const pointsField = await this.resolveStoryPointsField();

    if (!pointsField) {
      throw new IntegrationError(
        'This Jira project has no story points field, so the estimate could not be written back.',
        409,
      );
    }

    await this.request(`/rest/api/3/issue/${encodeURIComponent(issueKey)}`, {
      method: 'PUT',
      body: JSON.stringify({ fields: { [pointsField]: storyPoints } }),
    });
  }
}

async function safeText(response: Response): Promise<string> {
  try {
    return (await response.text()).slice(0, 500);
  } catch {
    return '<unreadable>';
  }
}
