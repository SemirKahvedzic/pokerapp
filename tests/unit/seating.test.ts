import { describe, expect, it } from 'vitest';

import { seatAngles, seatsAround } from '@/lib/session/seating';

/**
 * Ten people around a table.
 *
 * The round-table layout shipped spacing seats by equal angle, which is only
 * even on a circle. On the wide ellipse the table actually is, that bunches
 * seats at the two ends of the long axis - fine for five, and at ten it draws
 * two people on top of each other. What is pinned here is the spacing itself:
 * equal distance along the perimeter, at any seat count.
 */

const RADII = { x: 43, y: 34 };

/** Distance between neighbouring seats, in the same percent units. */
function gaps(count: number): number[] {
  const seats = seatsAround(count, RADII);
  return seats.map((seat, index) => {
    const next = seats[(index + 1) % seats.length]!;
    return Math.hypot(next.left - seat.left, next.top - seat.top);
  });
}

describe('seatAngles', () => {
  it('seats the first person at the bottom of the table', () => {
    // Bottom in screen coordinates, where y grows downwards.
    const [first] = seatsAround(8, RADII);

    expect(first?.left).toBeCloseTo(50, 5);
    expect(first?.top).toBeCloseTo(50 + RADII.y, 5);
  });

  it('goes around once, in order, without repeating a place', () => {
    const angles = seatAngles(10, RADII);

    expect(angles).toHaveLength(10);
    for (let i = 1; i < angles.length; i += 1) {
      expect(angles[i]!).toBeGreaterThan(angles[i - 1]!);
    }
    expect(angles[9]! - angles[0]!).toBeLessThan(Math.PI * 2);
  });

  it('spaces ten seats evenly along the perimeter', () => {
    const measured = gaps(10);
    const smallest = Math.min(...measured);
    const largest = Math.max(...measured);

    // Chords of equal arcs, so not identical - but within a few percent.
    expect(largest / smallest).toBeLessThan(1.1);
  });

  it('keeps twelve seats apart too', () => {
    // The check that would have caught the original: with equal angles the
    // tightest gap at twelve seats is less than half the widest.
    const measured = gaps(12);

    expect(Math.max(...measured) / Math.min(...measured)).toBeLessThan(1.15);
  });

  it('leaves room for a name between neighbours', () => {
    // A seat is 5rem wide against a 16/3-ish table; below about 9% of the
    // container the labels start to touch.
    expect(Math.min(...gaps(10))).toBeGreaterThan(9);
  });

  it('handles the empty and single cases', () => {
    expect(seatAngles(0, RADII)).toEqual([]);
    expect(seatsAround(1, RADII)[0]?.left).toBeCloseTo(50, 5);
  });

  it('lines the cards up with the seats they belong to', () => {
    // Same angles, smaller ring: the card sits between its owner and the
    // middle of the table rather than in front of somebody else.
    const angles = seatAngles(10, RADII);
    const seats = seatsAround(10, RADII, angles);
    const cards = seatsAround(10, { x: 27, y: 19 }, angles);

    const fromCentre = (point: { left: number; top: number }) =>
      Math.hypot(point.left - 50, point.top - 50);

    seats.forEach((seat, index) => {
      const card = cards[index]!;
      expect(fromCentre(card)).toBeLessThan(fromCentre(seat));
      // Same side of the table, for everyone not sitting on the axis where
      // that question has no answer.
      if (Math.abs(seat.left - 50) > 0.01) {
        expect(Math.sign(card.left - 50)).toBe(Math.sign(seat.left - 50));
      }
    });
  });
});
