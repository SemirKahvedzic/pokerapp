/**
 * Where people sit around the table.
 *
 * Spacing seats by equal angle looks right on a circle and wrong on anything
 * else: on a wide ellipse, equal angles bunch seats up at the two ends of the
 * long axis and leave gaps along the top and bottom. With five people nobody
 * notices; with ten, two of them are drawn on top of each other.
 *
 * So seats are spaced by equal distance *along the perimeter* instead, which
 * is what "sitting evenly around a table" actually means. There is no closed
 * form for the arc length of an ellipse, so the perimeter is walked once at a
 * fine step and the angles are read back off it - a few hundred cheap
 * additions, once per render, for a layout that holds at any size.
 */

export interface Radii {
  readonly x: number;
  readonly y: number;
}

export interface Seat {
  /** Percentages of the container, ready for `left` and `top`. */
  readonly left: number;
  readonly top: number;
  /** Degrees, for the tilt of a card lying on the felt. */
  readonly tilt: number;
}

/** Fine enough that the residual spacing error is well under a pixel. */
const WALK_STEPS = 720;

/** The first seat is at the bottom: the viewer's own place, by convention. */
const START_ANGLE = Math.PI / 2;

/**
 * Angles, in radians, of `count` seats spaced evenly along the perimeter.
 *
 * Exported for its own sake: the spacing is the part worth testing, and it can
 * be checked without rendering anything.
 */
export function seatAngles(count: number, radii: Radii): number[] {
  if (count <= 0) return [];
  if (count === 1) return [START_ANGLE];

  // Walk the ellipse once, recording how far along we are at each step.
  const step = (Math.PI * 2) / WALK_STEPS;
  const cumulative: number[] = [0];
  let total = 0;

  for (let i = 1; i <= WALK_STEPS; i += 1) {
    const previous = START_ANGLE + (i - 1) * step;
    const current = START_ANGLE + i * step;
    const dx = radii.x * (Math.cos(current) - Math.cos(previous));
    const dy = radii.y * (Math.sin(current) - Math.sin(previous));
    total += Math.hypot(dx, dy);
    cumulative.push(total);
  }

  const angles: number[] = [];
  let walked = 1;

  for (let seat = 0; seat < count; seat += 1) {
    const target = (seat / count) * total;
    // The walk is monotonic, so this scan never goes backwards.
    while (walked < WALK_STEPS && cumulative[walked]! < target) walked += 1;

    const before = cumulative[walked - 1]!;
    const after = cumulative[walked]!;
    const within = after === before ? 0 : (target - before) / (after - before);
    angles.push(START_ANGLE + (walked - 1 + within) * step);
  }

  return angles;
}

/**
 * Seat positions as percentages, plus the tilt for the card in front of each.
 *
 * `radii` is the ring the seats sit on; pass a smaller ring for the cards and
 * the two stay lined up, because both are derived from the same angles.
 */
export function seatsAround(count: number, radii: Radii, angles?: readonly number[]) {
  const resolved = angles ?? seatAngles(count, radii);

  return resolved.map<Seat>((angle) => ({
    left: 50 + radii.x * Math.cos(angle),
    top: 50 + radii.y * Math.sin(angle),
    // A card on the left of the table leans one way, one on the right the
    // other, and the one nearest the viewer lies square.
    tilt: Math.cos(angle) * 7,
  }));
}
