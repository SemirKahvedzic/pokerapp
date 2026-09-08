import { describe, expect, it } from 'vitest';

import { buildJql, issueRequest } from '@/integrations/jira/query';
import type { IssueSearchOptions } from '@/integrations/types';

/**
 * Where the issues come from.
 *
 * One Jira project often holds a board per team - SOFT with a soft-world board
 * next to three others - and `project = SOFT` returns all of them mixed
 * together. Board scoping is the answer, and it changes which API answers the
 * search, so both the JQL and the endpoint are pinned here.
 */

const POINTS = 'customfield_10016';
const FIELDS = ['summary', 'status'] as const;
const SUBTASKS = 'issuetype NOT IN subTaskIssueTypes()';

const search = (options: IssueSearchOptions) => buildJql(options, POINTS);

describe('buildJql', () => {
  it('filters by project, text and estimate', () => {
    expect(
      search({ projectKey: 'SOFT', query: 'invite flow', unestimatedOnly: true }),
    ).toBe(
      'project = "SOFT" AND text ~ "invite flow" AND ' +
        `"${POINTS}" IS EMPTY AND ${SUBTASKS} AND ` +
        'statusCategory != Done ORDER BY created DESC',
    );
  });

  it('leaves the ordering to Jira when a board is in play', () => {
    const jql = search({
      projectKey: 'SOFT',
      board: { id: '42', scope: { kind: 'board' } },
    });

    // Rank order is what the team sees in the backlog; ours would shuffle it.
    expect(jql).not.toContain('ORDER BY');
    expect(jql).toBe(`project = "SOFT" AND ${SUBTASKS} AND statusCategory != Done`);
  });

  it('asks for exactly the chosen keys, with nothing else applied', () => {
    // An import must not re-filter what the moderator already ticked: an issue
    // estimated or closed since the list was drawn is still theirs to import.
    const jql = search({
      keys: ['SOFT-284', 'SOFT-291'],
      projectKey: 'OTHER',
      unestimatedOnly: true,
    });

    expect(jql).toBe('key IN ("SOFT-284", "SOFT-291")');
  });

  it('escapes quotes and backslashes in anything interpolated', () => {
    expect(search({ query: 'say "hi"' })).toContain('text ~ "say \\"hi\\""');
    expect(search({ projectKey: 'A\\B' })).toContain('project = "A\\\\B"');
  });

  it('omits the estimate clause when the instance has no points field', () => {
    expect(buildJql({ projectKey: 'SOFT', unestimatedOnly: true }, null)).toBe(
      `project = "SOFT" AND ${SUBTASKS} AND statusCategory != Done ORDER BY created DESC`,
    );
  });
});

describe('buildJql issue types', () => {
  it('asks for the chosen types by name', () => {
    const jql = search({ projectKey: 'SOFT', issueTypes: ['Story'] });

    expect(jql).toContain('issuetype IN ("Story")');
    // Naming types makes the sub-task exclusion redundant: a sub-task type is
    // not in the list either way.
    expect(jql).not.toContain('subTaskIssueTypes');
  });

  it('takes the tracker at its word about names', () => {
    // "User Story" and translated names are both ordinary here, and a name
    // with a quote in it must not break out of the clause.
    const jql = search({ projectKey: 'SOFT', issueTypes: ['User Story', 'Zadanie "A"'] });

    expect(jql).toContain('issuetype IN ("User Story", "Zadanie \\"A\\"")');
  });

  it('excludes sub-tasks when no type is named', () => {
    expect(search({ projectKey: 'SOFT' })).toContain(SUBTASKS);
    expect(search({ projectKey: 'SOFT', issueTypes: [] })).toContain(SUBTASKS);
  });

  it('leaves an import by key alone', () => {
    // The moderator already chose these; filtering them by type now would
    // drop a sub-task they deliberately picked.
    const jql = search({ keys: ['SOFT-1'], issueTypes: ['Story'] });

    expect(jql).toBe('key IN ("SOFT-1")');
  });
});

describe('issueRequest', () => {
  it('posts to the v3 search when no board is chosen', () => {
    const request = issueRequest({ projectKey: 'SOFT' }, POINTS, FIELDS, 50);

    expect(request.method).toBe('POST');
    expect(request.path).toBe('/rest/api/3/search/jql');
    expect(JSON.parse(request.body ?? '{}')).toMatchObject({
      maxResults: 50,
      fields: ['summary', 'status'],
    });
  });

  it('reads a whole board through the Agile API', () => {
    const request = issueRequest(
      { board: { id: '42', scope: { kind: 'board' } } },
      POINTS,
      FIELDS,
      25,
    );

    expect(request.method).toBe('GET');
    expect(request.path).toContain('/rest/agile/1.0/board/42/issue?');
    expect(request.path).toContain('maxResults=25');
    expect(request.body).toBeUndefined();
  });

  it('reads the backlog and a single sprint from their own endpoints', () => {
    expect(
      issueRequest({ board: { id: '42', scope: { kind: 'backlog' } } }, null, FIELDS, 10)
        .path,
    ).toContain('/rest/agile/1.0/board/42/backlog?');

    expect(
      issueRequest(
        { board: { id: '42', scope: { kind: 'sprint', sprintId: '77' } } },
        null,
        FIELDS,
        10,
      ).path,
    ).toContain('/rest/agile/1.0/board/42/sprint/77/issue?');
  });

  it('escapes board and sprint ids into the path', () => {
    const request = issueRequest(
      { board: { id: 'a/b', scope: { kind: 'sprint', sprintId: 'c d' } } },
      null,
      FIELDS,
      10,
    );

    expect(request.path).toContain('/board/a%2Fb/sprint/c%20d/issue');
  });
});
