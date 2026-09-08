import type { IntegrationProvider, StoryPriority } from '@/generated/prisma/enums';

/**
 * The issue-tracker contract.
 *
 * Jira is one implementation of this interface, not a special case wired into
 * the UI. Adding Linear or Azure DevOps means writing another implementation
 * and registering it - no page, component or service needs to change.
 */

export interface TrackerProject {
  readonly id: string;
  readonly key: string;
  readonly name: string;
  readonly avatarUrl: string | null;
}

/**
 * A team's slice of a project.
 *
 * One Jira project commonly holds a board per team, and nothing in the issues
 * themselves says which board they belong to - the board's filter does.
 */
export interface TrackerBoard {
  readonly id: string;
  readonly name: string;
  /** Jira's own word for it: "scrum" or "kanban". Kanban boards have no sprints. */
  readonly type: string;
}

export interface TrackerSprint {
  readonly id: string;
  readonly name: string;
  readonly state: 'active' | 'future' | 'closed';
}

/**
 * Which part of a board to read.
 *
 * Modelled as a union rather than a board id plus two optional flags, so
 * "backlog and also sprint 42" cannot be expressed.
 */
export type BoardScope =
  | { readonly kind: 'board' }
  | { readonly kind: 'backlog' }
  | { readonly kind: 'sprint'; readonly sprintId: string };

export interface TrackerIssue {
  readonly id: string;
  /** The human-facing key, e.g. "PROJ-123". */
  readonly key: string;
  readonly title: string;
  readonly description: string | null;
  readonly priority: StoryPriority;
  readonly labels: readonly string[];
  readonly assigneeName: string | null;
  readonly status: string;
  readonly url: string;
  /** Story points already recorded upstream, if any. */
  readonly existingEstimate: number | null;
}

export interface IssueSearchOptions {
  readonly projectKey?: string | undefined;
  /** Narrow to one board, and to one part of it. */
  readonly board?: { readonly id: string; readonly scope: BoardScope } | undefined;
  /**
   * Fetch these exact issues and ignore every other filter. Used by the
   * import, which already knows what the moderator ticked.
   */
  readonly keys?: readonly string[] | undefined;
  /** Free-text search over summary and description. */
  readonly query?: string | undefined;
  /** Exclude issues that already carry an estimate. */
  readonly unestimatedOnly?: boolean | undefined;
  readonly limit?: number | undefined;
}

export interface TrackerCredentials {
  readonly baseUrl: string;
  readonly accountEmail: string;
  readonly apiToken: string;
}

export interface IssueTrackerProvider {
  readonly provider: IntegrationProvider;

  /** Verify the credentials work, and return the account they belong to. */
  verify(): Promise<{ accountName: string }>;

  listProjects(): Promise<TrackerProject[]>;

  /**
   * Boards within a project, and the sprints on one.
   *
   * Optional because the concept does not travel: Linear has teams, Azure
   * DevOps has area paths, and a tracker without any of it is still worth
   * importing from. The UI hides the pickers when these are absent or empty.
   */
  listBoards?(projectKey?: string): Promise<TrackerBoard[]>;
  listSprints?(boardId: string): Promise<TrackerSprint[]>;

  searchIssues(options: IssueSearchOptions): Promise<TrackerIssue[]>;

  /**
   * Write an agreed estimate back to the tracker.
   *
   * Optional because not every tracker exposes a writable points field, and a
   * read-only integration is still useful.
   */
  pushEstimate?(issueKey: string, storyPoints: number): Promise<void>;
}

/** Raised for any tracker failure, with a message safe to show a moderator. */
export class IntegrationError extends Error {
  readonly status: number;

  constructor(message: string, status = 502, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'IntegrationError';
    this.status = status;
  }
}
