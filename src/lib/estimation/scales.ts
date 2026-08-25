import { EstimationScaleType } from '@/generated/prisma/enums';

/**
 * Estimation scales.
 *
 * A card's *face* (the string shown on it) is the canonical stored value.
 * Statistics use a numeric projection of that face, which is deliberately
 * partial: "?", infinity and t-shirt sizes have no meaningful number and are
 * excluded from averages rather than being coerced to zero.
 */

export const CARD_UNKNOWN = '?';
export const CARD_INFINITY = '∞'; // ∞
export const CARD_HALF = '½'; // ½
export const CARD_COFFEE = '☕'; // ☕ (break) - available to custom scales

/** Faces that express "no estimate" rather than a size. */
export const NON_ESTIMATING_CARDS: readonly string[] = [
  CARD_UNKNOWN,
  CARD_INFINITY,
  CARD_COFFEE,
];

export interface ScaleDefinition {
  readonly type: EstimationScaleType;
  readonly label: string;
  readonly description: string;
  readonly values: readonly string[];
  /** Whether the scale yields numbers that can be averaged. */
  readonly numeric: boolean;
}

const FIBONACCI: ScaleDefinition = {
  type: EstimationScaleType.FIBONACCI,
  label: 'Fibonacci',
  description: 'Classic Planning Poker deck. Widening gaps discourage false precision.',
  values: ['1', '2', '3', '5', '8', '13', '21', '34', '55', CARD_INFINITY, CARD_UNKNOWN],
  numeric: true,
};

const MODIFIED_FIBONACCI: ScaleDefinition = {
  type: EstimationScaleType.MODIFIED_FIBONACCI,
  label: 'Modified Fibonacci',
  description: 'Adds 0 and a half point for trivial work.',
  values: ['0', CARD_HALF, '1', '2', '3', '5', '8', '13', '21', CARD_UNKNOWN],
  numeric: true,
};

const TSHIRT: ScaleDefinition = {
  type: EstimationScaleType.TSHIRT,
  label: 'T-shirt sizes',
  description:
    'Relative sizing without numbers. Shows a distribution instead of an average.',
  values: ['XS', 'S', 'M', 'L', 'XL', 'XXL'],
  numeric: false,
};

const POWERS_OF_TWO: ScaleDefinition = {
  type: EstimationScaleType.POWERS_OF_TWO,
  label: 'Powers of two',
  description: 'Doubling scale, common for infrastructure and spike work.',
  values: ['0', '1', '2', '4', '8', '16', '32', '64', CARD_UNKNOWN],
  numeric: true,
};

const CUSTOM: ScaleDefinition = {
  type: EstimationScaleType.CUSTOM,
  label: 'Custom',
  description: 'Define your own card values.',
  values: [],
  numeric: true,
};

export const ESTIMATION_SCALES: Readonly<Record<EstimationScaleType, ScaleDefinition>> = {
  [EstimationScaleType.FIBONACCI]: FIBONACCI,
  [EstimationScaleType.MODIFIED_FIBONACCI]: MODIFIED_FIBONACCI,
  [EstimationScaleType.TSHIRT]: TSHIRT,
  [EstimationScaleType.POWERS_OF_TWO]: POWERS_OF_TWO,
  [EstimationScaleType.CUSTOM]: CUSTOM,
};

/** Presets offered in the create-session form, in display order. */
export const SELECTABLE_SCALES: readonly ScaleDefinition[] = [
  FIBONACCI,
  MODIFIED_FIBONACCI,
  TSHIRT,
  POWERS_OF_TWO,
  CUSTOM,
];

export const CUSTOM_SCALE_LIMITS = {
  minValues: 2,
  maxValues: 15,
  maxValueLength: 6,
} as const;

/**
 * Numeric projection of a card face, or null when the face carries no size.
 *
 * Returning null (rather than 0) is what keeps "?" from dragging an average
 * down, and is relied upon by every statistic.
 */
export function parseCardValue(value: string): number | null {
  const face = value.trim();
  if (face.length === 0) return null;
  if (NON_ESTIMATING_CARDS.includes(face)) return null;
  if (face === CARD_HALF) return 0.5;
  if (face === '1/2') return 0.5;

  const parsed = Number(face);
  return Number.isFinite(parsed) ? parsed : null;
}

/** True when the face contributes to averages and medians. */
export function isNumericCard(value: string): boolean {
  return parseCardValue(value) !== null;
}

/** Resolve the card faces for a session's configured scale. */
export function resolveScaleValues(
  type: EstimationScaleType,
  customValues: readonly string[] = [],
): readonly string[] {
  if (type === EstimationScaleType.CUSTOM) return customValues;
  return ESTIMATION_SCALES[type].values;
}

/**
 * Clean up moderator-supplied custom values: trim, drop blanks, de-duplicate
 * while preserving the order they were entered in.
 */
export function normalizeCustomValues(input: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const raw of input) {
    const value = raw.trim();
    if (value.length === 0 || seen.has(value)) continue;
    seen.add(value);
    result.push(value);
  }

  return result;
}

/**
 * A vote is only accepted if its face is on the session's own deck. This is
 * enforced server-side so a crafted request cannot inject an arbitrary value.
 */
export function isValidCardValue(scaleValues: readonly string[], value: string): boolean {
  return scaleValues.includes(value);
}

/** Sort card faces by size, keeping non-numeric faces at the end. */
export function compareCardValues(a: string, b: string): number {
  const left = parseCardValue(a);
  const right = parseCardValue(b);

  if (left !== null && right !== null) return left - right;
  if (left !== null) return -1;
  if (right !== null) return 1;
  return a.localeCompare(b);
}
