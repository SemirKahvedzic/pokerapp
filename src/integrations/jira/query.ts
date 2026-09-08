import type { IssueSearchOptions } from '../types';

/**
 * Which Jira endpoint answers a search, and with what JQL.
 *
 * Pure, and separate from the client, because this is where the awkward
 * decisions live and they are worth testing without a Jira account.
 *
 * Two APIs are in play. Boards do not exist in the REST v3 API at all - they
 * belong to the Agile API, whose `/board/{id}/...` endpoints apply the board's
 * own filter server-side. That is the whole point: one project can hold a
 * board per team, and "project = SOFT" cannot tell them apart.
 */

export interface IssueRequest {
  readonly method: 'GET' | 'POST';
  readonly path: string;
  /** Present on POST only. */
  readonly body?: string;
}

/**
 * Escape a value for interpolation into a quoted JQL string.
 *
 * Search input is escaped and wrapped rather than concatenated: JQL is a query
 * language, and an unescaped quote in a search box would otherwise change the
 * meaning of the query.
 */
export function escapeJql(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

/**
 * The JQL for a search.
 *
 * `keys` short-circuits everything else. An import already knows exactly which
 * issues the moderator ticked, and applying the browse-time filters to that
 * list would silently drop the ones that have since been estimated or closed -
 * refusing to import what somebody just chose is worse than importing a done
 * issue.
 *
 * Board-scoped searches get no `ORDER BY`, so Jira's own rank ordering stands.
 * That is the order the team sees in the backlog, and the top of it is what
 * they are about to estimate; `created DESC` would shuffle it.
 */
export function buildJql(
  options: IssueSearchOptions,
  pointsField: string | null,
): string {
  if (options.keys && options.keys.length > 0) {
    const keys = options.keys.map((key) => `"${escapeJql(key)}"`).join(', ');
    return `key IN (${keys})`;
  }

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

  /*
   * Sub-tasks are excluded whichever types were asked for. A planning session
   * estimates the thing in the backlog, not the checklist under it, and
   * `subTaskIssueTypes()` is how JQL says that without knowing what this
   * instance calls them.
   */
  if (options.issueTypes && options.issueTypes.length > 0) {
    const names = options.issueTypes.map((name) => `"${escapeJql(name)}"`).join(', ');
    clauses.push(`issuetype IN (${names})`);
  } else {
    clauses.push('issuetype NOT IN subTaskIssueTypes()');
  }

  // Estimating something already shipped is rarely the intent.
  clauses.push('statusCategory != Done');

  const jql = clauses.join(' AND ');
  return options.board ? jql : `${jql} ORDER BY created DESC`;
}

/** The Agile path for a board scope, relative to the board. */
function boardPath(board: NonNullable<IssueSearchOptions['board']>): string {
  const base = `/rest/agile/1.0/board/${encodeURIComponent(board.id)}`;
  switch (board.scope.kind) {
    case 'backlog':
      // Issues on the board that are in no sprint - the pile a planning
      // session usually works through.
      return `${base}/backlog`;
    case 'sprint':
      return `${base}/sprint/${encodeURIComponent(board.scope.sprintId)}/issue`;
    case 'board':
      return `${base}/issue`;
  }
}

/**
 * The request that answers a search.
 *
 * The REST v3 search is a POST because its JQL and field list can be long
 * enough to worry about URL limits. The Agile endpoints are GET-only, so
 * board-scoped searches go through the query string instead - Atlassian's
 * limit there is generous and our JQL is short.
 */
export function issueRequest(
  options: IssueSearchOptions,
  pointsField: string | null,
  fields: readonly string[],
  maxResults: number,
): IssueRequest {
  const jql = buildJql(options, pointsField);

  if (options.board) {
    const params = new URLSearchParams({
      jql,
      fields: fields.join(','),
      maxResults: String(maxResults),
    });
    return { method: 'GET', path: `${boardPath(options.board)}?${params.toString()}` };
  }

  return {
    method: 'POST',
    path: '/rest/api/3/search/jql',
    body: JSON.stringify({ jql, maxResults, fields: [...fields] }),
  };
}
