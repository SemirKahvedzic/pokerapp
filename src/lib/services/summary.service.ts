import { StoryStatus } from '@/generated/prisma/enums';

import { ForbiddenError, NotFoundError } from '../api/errors';
import { canExportSession, canPushEstimates, type Actor } from '../auth/permissions';
import { prisma } from '../db';
import { findDecidingRound } from '../estimation/rounds';
import { hasConsensus } from '../estimation/stats';
import type { SessionSummaryDto, SessionSummaryStoryDto } from '../session/dto';
import { serializeUser } from '../session/serialize';
import { toAuthContext } from '../session/snapshot';

/**
 * End-of-session summary.
 *
 * Prefers the frozen `session_results` row when the session is finished, and
 * only recomputes for a session still in progress - so the summary of a past
 * session is exactly what was reported on the day.
 */
export async function getSessionSummary(
  actor: Actor,
  identifier: { id: string } | { code: string },
): Promise<SessionSummaryDto> {
  const session = await prisma.planningSession.findUnique({
    where: identifier as { id: string },
    include: {
      team: { select: { id: true, name: true } },
      createdBy: { select: { id: true, name: true, image: true, isGuest: true } },
      result: true,
      participants: { select: { userId: true, role: true } },
      stories: {
        orderBy: { position: 'asc' },
        include: {
          rounds: {
            orderBy: { roundNumber: 'asc' },
            include: { votes: { select: { userId: true, value: true } } },
          },
        },
      },
    },
  });

  if (!session) throw new NotFoundError('This planning session could not be found.');

  const authContext = toAuthContext(session, actor.id);
  if (!canExportSession(actor, authContext)) {
    throw new ForbiddenError('You do not have access to this session.');
  }

  const stories: SessionSummaryStoryDto[] = session.stories.map((story) => {
    const decidingRound = findDecidingRound(story.rounds);

    return {
      id: story.id,
      title: story.title,
      externalKey: story.externalKey,
      status: story.status,
      finalEstimate: story.finalEstimate,
      // Recorded by the session closing rather than by a person.
      autoEstimated: story.finalEstimate !== null && story.finalizedById === null,
      rounds: story.rounds.length,
      votes: decidingRound?.votes.map((vote) => vote.value) ?? [],
      consensus: decidingRound ? hasConsensus(decidingRound.votes) : false,
      durationMs: story.estimationDurationMs,
      inTracker:
        story.estimatePushedAt !== null &&
        (story.finalizedAt === null || story.finalizedAt <= story.estimatePushedAt),
    };
  });

  const estimated = stories.filter((story) => story.status === StoryStatus.ESTIMATED);
  const skipped = stories.filter((story) => story.status === StoryStatus.SKIPPED);

  const numericEstimates = session.stories
    .map((story) => story.finalNumericEstimate)
    .filter((value): value is number => value !== null);

  const durationMs =
    session.result?.durationMs ??
    (session.startedAt
      ? (session.completedAt ?? new Date()).getTime() - session.startedAt.getTime()
      : 0);

  return {
    session: {
      id: session.id,
      code: session.code,
      name: session.name,
      description: session.description,
      status: session.status,
      isDemo: session.isDemo,
      team: session.team,
      createdBy: serializeUser(session.createdBy),
      startedAt: session.startedAt?.toISOString() ?? null,
      completedAt: session.completedAt?.toISOString() ?? null,
      createdAt: session.createdAt.toISOString(),
    },
    totalStories: session.result?.totalStories ?? stories.length,
    estimatedStories: session.result?.estimatedStories ?? estimated.length,
    skippedStories: session.result?.skippedStories ?? skipped.length,
    pendingStories:
      session.result?.pendingStories ??
      stories.length - estimated.length - skipped.length,
    durationMs,
    averageEstimate:
      session.result?.averageEstimate ??
      (numericEstimates.length > 0
        ? Math.round(
            (numericEstimates.reduce((sum, value) => sum + value, 0) /
              numericEstimates.length) *
              100,
          ) / 100
        : null),
    consensusRate:
      session.result?.consensusRate ??
      (estimated.length > 0
        ? Math.round(
            (estimated.filter((story) => story.consensus).length / estimated.length) *
              1000,
          ) / 1000
        : 0),
    totalRounds:
      session.result?.totalRounds ??
      stories.reduce((sum, story) => sum + story.rounds, 0),
    participantCount: session.result?.participantCount ?? session.participants.length,
    stories,
    canPushEstimates: canPushEstimates(actor, authContext),
  };
}

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

/** RFC 4180 escaping: quote when the value contains a comma, quote or newline. */
function csvCell(value: string | number | null): string {
  if (value === null) return '';
  const text = String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function summaryToCsv(summary: SessionSummaryDto): string {
  const header = [
    'Story',
    'Issue key',
    'Status',
    'Final estimate',
    'Auto-filled',
    'Rounds',
    'Votes',
    'Consensus',
    'Duration (min)',
  ];

  const rows = summary.stories.map((story) => [
    csvCell(story.title),
    csvCell(story.externalKey),
    csvCell(story.status),
    csvCell(story.finalEstimate),
    csvCell(story.finalEstimate === null ? '' : story.autoEstimated ? 'yes' : 'no'),
    csvCell(story.rounds),
    csvCell(story.votes.join(' ')),
    csvCell(story.consensus ? 'yes' : 'no'),
    csvCell(story.durationMs === null ? null : Math.round(story.durationMs / 60_000)),
  ]);

  // A BOM so Excel opens UTF-8 (and card faces like the infinity glyph)
  // correctly instead of mangling them.
  return `﻿${[header, ...rows].map((row) => row.join(',')).join('\r\n')}\r\n`;
}

/**
 * Minimal PDF via pdf-lib.
 *
 * Chosen over a headless browser because it is pure JavaScript: no Chromium
 * to install, and it works unchanged on a serverless host.
 */
export async function summaryToPdf(summary: SessionSummaryDto): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');

  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  const pageSize: [number, number] = [595.28, 841.89]; // A4 portrait
  let page = doc.addPage(pageSize);
  const margin = 48;
  let y = pageSize[1] - margin;

  const ink = rgb(0.09, 0.09, 0.12);
  const muted = rgb(0.45, 0.45, 0.5);

  /** pdf-lib's standard fonts are WinAnsi; anything else throws on encode. */
  const ascii = (text: string) => text.replace(/[^\x20-\x7E]/g, '?');

  const write = (
    text: string,
    options: { size?: number; bold?: boolean; color?: typeof ink; x?: number } = {},
  ) => {
    const size = options.size ?? 10;
    if (y < margin + size) {
      page = doc.addPage(pageSize);
      y = pageSize[1] - margin;
    }
    page.drawText(ascii(text), {
      x: options.x ?? margin,
      y,
      size,
      font: options.bold ? bold : font,
      color: options.color ?? ink,
    });
    y -= size + 6;
  };

  write(summary.session.name, { size: 20, bold: true });
  write(`${summary.session.team?.name ?? 'No team'} · ${summary.session.code}`, {
    size: 10,
    color: muted,
  });
  y -= 8;

  write('Summary', { size: 13, bold: true });
  write(`Stories: ${summary.totalStories}`);
  write(`Estimated: ${summary.estimatedStories}`);
  write(`Skipped: ${summary.skippedStories}`);
  write(`Duration: ${Math.round(summary.durationMs / 60_000)} minutes`);
  write(`Average estimate: ${summary.averageEstimate ?? 'n/a'}`);
  write(`Consensus rate: ${Math.round(summary.consensusRate * 100)}%`);
  y -= 10;

  write('Stories', { size: 13, bold: true });
  for (const story of summary.stories) {
    const key = story.externalKey ? `${story.externalKey} · ` : '';
    write(`${key}${story.title}`, { bold: true });
    const estimate = story.finalEstimate
      ? `${story.finalEstimate}${story.autoEstimated ? ' (auto)' : ''}`
      : '—';
    write(
      `Estimate: ${estimate} · Rounds: ${story.rounds} · ` +
        `Votes: ${story.votes.join(', ') || '—'} · ` +
        `Consensus: ${story.consensus ? 'yes' : 'no'}`,
      { size: 9, color: muted, x: margin + 12 },
    );
    y -= 4;
  }

  return doc.save();
}
