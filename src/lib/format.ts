/**
 * Presentation helpers.
 *
 * Kept together so a duration or a date reads the same on the dashboard, in
 * history and in an export.
 */

export function formatDurationMinutes(ms: number | null): string {
  if (ms === null || ms <= 0) return '–';

  const totalMinutes = Math.round(ms / 60_000);
  if (totalMinutes < 60) return `${totalMinutes} min`;

  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return minutes === 0 ? `${hours} h` : `${hours} h ${minutes} min`;
}

export function formatClock(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad = (value: number) => String(value).padStart(2, '0');

  return hours > 0
    ? `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`
    : `${pad(minutes)}:${pad(seconds)}`;
}

export function formatPercent(ratio: number | null): string {
  if (ratio === null) return '–';
  return `${Math.round(ratio * 100)}%`;
}

export function formatNumber(value: number | null, fallback = '–'): string {
  if (value === null) return fallback;
  return String(value);
}

/**
 * Cut text to at most `limit` characters, on a word boundary.
 *
 * Prose is cut back to the last space before the limit rather than
 * mid-word, because a preview ending in "the specificat" reads as a bug.
 * A single unbroken run longer than the limit - a URL, a stack trace - has
 * no boundary to find, so it is cut where it lands.
 */
export function truncateAtWord(text: string, limit: number): string {
  if (text.length <= limit) return text;

  const cut = text.slice(0, limit);
  const lastBreak = cut.search(/\s\S*$/);
  // Only honour the boundary when it leaves most of the allowance in
  // place; a break at character 4 of 1000 is not a word boundary worth
  // having.
  const kept = lastBreak > limit * 0.6 ? cut.slice(0, lastBreak) : cut;

  return kept.trimEnd();
}

const DATE_FORMAT = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

const DATE_TIME_FORMAT = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

export function formatDate(value: string | Date): string {
  return DATE_FORMAT.format(typeof value === 'string' ? new Date(value) : value);
}

export function formatDateTime(value: string | Date): string {
  return DATE_TIME_FORMAT.format(typeof value === 'string' ? new Date(value) : value);
}

/** "3 days ago", for recency in lists where the exact date is noise. */
export function formatRelative(value: string | Date): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  const diffMs = Date.now() - date.getTime();
  const diffDays = Math.floor(diffMs / 86_400_000);

  if (diffMs < 60_000) return 'just now';
  if (diffMs < 3_600_000) return `${Math.floor(diffMs / 60_000)} min ago`;
  if (diffDays < 1) return `${Math.floor(diffMs / 3_600_000)} h ago`;
  if (diffDays === 1) return 'yesterday';
  if (diffDays < 7) return `${diffDays} days ago`;
  return formatDate(date);
}
