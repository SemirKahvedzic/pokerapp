import { StoryPriority } from '@/generated/prisma/enums';

import {
  IntegrationError,
  type IssueSearchOptions,
  type IssueTrackerProvider,
  type TrackerCredentials,
  type TrackerIssue,
  type TrackerProject,
} from '../types';
import { adfToPlainText, mapJiraPriority, storyPointsFieldOf } from './mapper';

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
    const jql = buildJql(options, pointsField);

    const body = {
      jql,
      maxResults: Math.min(options.limit ?? DEFAULT_LIMIT, 100),
      fields: [
        'summary',
        'description',
        'priority',
        'labels',
        'assignee',
        'status',
        ...(pointsField ? [pointsField] : []),
      ],
    };

    const result = await this.request<{ issues: JiraIssue[] }>('/rest/api/3/search/jql', {
      method: 'POST',
      body: JSON.stringify(body),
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

/**
 * Build the JQL for a search.
 *
 * User input is escaped and wrapped rather than concatenated: JQL is a query
 * language, and an unescaped quote in a search box would otherwise change the
 * meaning of the query.
 */
function buildJql(options: IssueSearchOptions, pointsField: string | null): string {
  const clauses: string[] = [];

  if (options.projectKey) {
    clauses.push(`project = "${escapeJql(options.projectKey)}"`);
  }
  if (options.query) {
    clauses.push(`text ~ "${escapeJql(options.query)}"`);
  }
  if (options.unestimatedOnly && pointsField) {
    clauses.push(`"${pointsField}" IS EMPTY`);
  }

  // Estimating something already shipped is rarely the intent.
  clauses.push('statusCategory != Done');

  return `${clauses.join(' AND ')} ORDER BY created DESC`;
}

function escapeJql(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

async function safeText(response: Response): Promise<string> {
  try {
    return (await response.text()).slice(0, 500);
  } catch {
    return '<unreadable>';
  }
}
