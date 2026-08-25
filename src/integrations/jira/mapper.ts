import { StoryPriority } from '@/generated/prisma/enums';

import type { TrackerIssue } from '../types';
import type { CreateStoryInput } from '@/lib/validation/story';

/**
 * Translation between Jira's shapes and ours.
 *
 * Pure, so the awkward parts - rich-text trees, per-instance custom field
 * ids, priority vocabularies that do not line up - are unit-testable without
 * a Jira account.
 */

/** Jira priority names vary by scheme; match on substance, not exact string. */
const PRIORITY_BY_KEYWORD: ReadonlyArray<[RegExp, StoryPriority]> = [
  [/highest|blocker|critical|p0/i, StoryPriority.HIGHEST],
  [/high|major|p1/i, StoryPriority.HIGH],
  [/lowest|trivial|p4/i, StoryPriority.LOWEST],
  [/low|minor|p3/i, StoryPriority.LOW],
  [/medium|normal|p2/i, StoryPriority.MEDIUM],
];

export function mapJiraPriority(name: string): StoryPriority {
  for (const [pattern, priority] of PRIORITY_BY_KEYWORD) {
    if (pattern.test(name)) return priority;
  }
  return StoryPriority.MEDIUM;
}

/**
 * Find the story-points field.
 *
 * Jira stores story points in a custom field whose id differs per instance,
 * and teams using both Jira Software and a company-managed project can have
 * two. Preference order matches Atlassian's own naming.
 */
export function storyPointsFieldOf(
  fields: ReadonlyArray<{ id: string; name: string }>,
): string | null {
  const byExactName = (target: string) =>
    fields.find((field) => field.name.toLowerCase() === target)?.id ?? null;

  return (
    byExactName('story points') ??
    byExactName('story point estimate') ??
    fields.find((field) => /story\s*points?/i.test(field.name))?.id ??
    null
  );
}

interface AdfNode {
  type?: string;
  text?: string;
  content?: AdfNode[];
}

/**
 * Flatten Atlassian Document Format to readable text.
 *
 * The planning room shows a description so the team can size the work; it
 * does not need to reproduce Jira's formatting. Paragraphs and list items
 * become line breaks so the shape of the text survives.
 */
export function adfToPlainText(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  // Older Jira instances (and some API paths) return plain strings.
  if (typeof value === 'string') return value.trim() || null;
  if (typeof value !== 'object') return null;

  const lines: string[] = [];

  const walk = (node: AdfNode, buffer: string[]): void => {
    if (node.type === 'text' && node.text) {
      buffer.push(node.text);
      return;
    }
    if (node.type === 'hardBreak') {
      buffer.push('\n');
      return;
    }

    const isBlock =
      node.type === 'paragraph' ||
      node.type === 'listItem' ||
      node.type === 'heading' ||
      node.type === 'codeBlock';

    if (isBlock) {
      const inner: string[] = [];
      for (const child of node.content ?? []) walk(child, inner);
      const text = inner.join('').trim();
      if (text) lines.push(node.type === 'listItem' ? `• ${text}` : text);
      return;
    }

    for (const child of node.content ?? []) walk(child, buffer);
  };

  walk(value as AdfNode, []);

  const text = lines.join('\n').trim();
  return text.length > 0 ? text : null;
}

/** Turn a tracker issue into the input the story service accepts. */
export function issueToStoryInput(issue: TrackerIssue): CreateStoryInput {
  return {
    title: issue.title,
    description: issue.description,
    priority: issue.priority,
    labels: [...issue.labels].slice(0, 12),
    externalKey: issue.key,
    externalUrl: issue.url,
    assigneeId: null,
  };
}
