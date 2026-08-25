import { describe, expect, it } from 'vitest';

import { StoryPriority } from '@/generated/prisma/enums';
import {
  adfToPlainText,
  issueToStoryInput,
  mapJiraPriority,
  storyPointsFieldOf,
} from '@/integrations/jira/mapper';
import type { TrackerIssue } from '@/integrations/types';

/**
 * The awkward parts of talking to Jira - rich text, per-instance field ids and
 * priority vocabularies that do not line up - are pure functions precisely so
 * they can be tested without a Jira account.
 */

describe('mapJiraPriority', () => {
  it('maps the default Jira scheme', () => {
    expect(mapJiraPriority('Highest')).toBe(StoryPriority.HIGHEST);
    expect(mapJiraPriority('High')).toBe(StoryPriority.HIGH);
    expect(mapJiraPriority('Medium')).toBe(StoryPriority.MEDIUM);
    expect(mapJiraPriority('Low')).toBe(StoryPriority.LOW);
    expect(mapJiraPriority('Lowest')).toBe(StoryPriority.LOWEST);
  });

  it('recognises the severity vocabulary teams often use instead', () => {
    expect(mapJiraPriority('Blocker')).toBe(StoryPriority.HIGHEST);
    expect(mapJiraPriority('Critical')).toBe(StoryPriority.HIGHEST);
    expect(mapJiraPriority('Major')).toBe(StoryPriority.HIGH);
    expect(mapJiraPriority('Minor')).toBe(StoryPriority.LOW);
    expect(mapJiraPriority('Trivial')).toBe(StoryPriority.LOWEST);
  });

  it('recognises P0..P4 labels', () => {
    expect(mapJiraPriority('P0')).toBe(StoryPriority.HIGHEST);
    expect(mapJiraPriority('P1')).toBe(StoryPriority.HIGH);
    expect(mapJiraPriority('P2')).toBe(StoryPriority.MEDIUM);
    expect(mapJiraPriority('P3')).toBe(StoryPriority.LOW);
    expect(mapJiraPriority('P4')).toBe(StoryPriority.LOWEST);
  });

  it('falls back to medium for a scheme we do not recognise', () => {
    expect(mapJiraPriority('Sometime maybe')).toBe(StoryPriority.MEDIUM);
    expect(mapJiraPriority('')).toBe(StoryPriority.MEDIUM);
  });
});

describe('storyPointsFieldOf', () => {
  it('prefers the exact "Story Points" field', () => {
    expect(
      storyPointsFieldOf([
        { id: 'customfield_10016', name: 'Story point estimate' },
        { id: 'customfield_10024', name: 'Story Points' },
      ]),
    ).toBe('customfield_10024');
  });

  it('falls back to the team-managed field name', () => {
    expect(
      storyPointsFieldOf([
        { id: 'customfield_10016', name: 'Story point estimate' },
        { id: 'summary', name: 'Summary' },
      ]),
    ).toBe('customfield_10016');
  });

  it('matches loosely when the instance has renamed it', () => {
    expect(
      storyPointsFieldOf([{ id: 'customfield_11000', name: 'Team Story Points (dev)' }]),
    ).toBe('customfield_11000');
  });

  it('returns null when there is no such field, so pushing degrades cleanly', () => {
    expect(storyPointsFieldOf([{ id: 'summary', name: 'Summary' }])).toBeNull();
    expect(storyPointsFieldOf([])).toBeNull();
  });
});

describe('adfToPlainText', () => {
  it('flattens paragraphs into lines', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'First paragraph.' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'Second paragraph.' }] },
      ],
    };
    expect(adfToPlainText(doc)).toBe('First paragraph.\nSecond paragraph.');
  });

  it('keeps list items recognisable', () => {
    const doc = {
      type: 'doc',
      content: [
        {
          type: 'bulletList',
          content: [
            {
              type: 'listItem',
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'One' }] }],
            },
            {
              type: 'listItem',
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Two' }] }],
            },
          ],
        },
      ],
    };
    // The nested paragraph is emitted by the listItem branch, so each bullet
    // is one line rather than a bullet followed by an orphan line.
    expect(adfToPlainText(doc)).toContain('One');
    expect(adfToPlainText(doc)).toContain('Two');
  });

  it('joins inline marks into one readable sentence', () => {
    const doc = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Users can ' },
            { type: 'text', text: 'reset', marks: [{ type: 'strong' }] },
            { type: 'text', text: ' their password.' },
          ],
        },
      ],
    };
    expect(adfToPlainText(doc)).toBe('Users can reset their password.');
  });

  it('accepts the plain strings older instances return', () => {
    expect(adfToPlainText('Just text')).toBe('Just text');
  });

  it('returns null for empty or missing descriptions', () => {
    expect(adfToPlainText(null)).toBeNull();
    expect(adfToPlainText(undefined)).toBeNull();
    expect(adfToPlainText('   ')).toBeNull();
    expect(adfToPlainText({ type: 'doc', content: [] })).toBeNull();
  });
});

describe('issueToStoryInput', () => {
  const issue: TrackerIssue = {
    id: '10001',
    key: 'PROJ-123',
    title: 'Implement password reset',
    description: 'Users can request a reset email.',
    priority: StoryPriority.HIGH,
    labels: ['authentication', 'backend'],
    assigneeName: 'Sarah Miller',
    status: 'To Do',
    url: 'https://example.atlassian.net/browse/PROJ-123',
    existingEstimate: null,
  };

  it('carries the tracker key and link onto the story', () => {
    const story = issueToStoryInput(issue);
    expect(story.externalKey).toBe('PROJ-123');
    expect(story.externalUrl).toBe('https://example.atlassian.net/browse/PROJ-123');
    expect(story.title).toBe('Implement password reset');
    expect(story.priority).toBe(StoryPriority.HIGH);
    expect(story.labels).toEqual(['authentication', 'backend']);
  });

  it('does not guess at a local assignee from a tracker display name', () => {
    // The Jira account and the app account are different identities; mapping
    // them by name would attach the wrong person.
    expect(issueToStoryInput(issue).assigneeId).toBeNull();
  });

  it('truncates label lists to what a story can hold', () => {
    const many = { ...issue, labels: Array.from({ length: 20 }, (_, i) => `l${i}`) };
    expect(issueToStoryInput(many).labels).toHaveLength(12);
  });
});
