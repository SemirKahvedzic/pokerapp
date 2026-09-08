/**
 * The four card suits, each as one SVG path drawn in a 24-unit box.
 *
 * Two places need these shapes - the page backdrop tiles them through `<use>`,
 * and the Open Graph image draws them through satori - so they live here
 * rather than being written twice and drifting apart. One box size means one
 * scale factor sizes any of them.
 *
 * Single paths rather than groups of primitives, because satori understands
 * `<path>` and little else. The club's three lobes are therefore circles
 * written as arc pairs, all wound the same way so that the subpaths union
 * under the nonzero fill rule instead of punching holes in each other.
 */
export const SUIT_PATHS = {
  spade:
    'M12 1.8c0 0-8.4 6.3-8.4 11.4 0 2.9 2 4.9 4.5 4.9 1.4 0 2.5-.6 3.2-1.5-.2 2.5-1.1 4.2-2.7 5.6h6.8c-1.6-1.4-2.5-3.1-2.7-5.6.7.9 1.8 1.5 3.2 1.5 2.5 0 4.5-2 4.5-4.9C20.4 8.1 12 1.8 12 1.8Z',
  heart:
    'M12 21.4S2.4 15.2 2.4 8.8C2.4 5.6 4.9 3 8.1 3c1.9 0 3.2 1 3.9 2.1.7-1.1 2-2.1 3.9-2.1 3.2 0 5.7 2.6 5.7 5.8 0 6.4-9.6 12.6-9.6 12.6Z',
  club: 'M12 3.4a3.8 3.8 0 1 0 0 7.6 3.8 3.8 0 1 0 0-7.6ZM7.4 10a3.8 3.8 0 1 0 0 7.6 3.8 3.8 0 1 0 0-7.6ZM16.6 10a3.8 3.8 0 1 0 0 7.6 3.8 3.8 0 1 0 0-7.6ZM10.6 13.2c0 4.3-.5 6.8-2 8.6h6.8c-1.5-1.8-2-4.3-2-8.6Z',
  diamond: 'M12 1.6 20.6 12 12 22.4 3.4 12Z',
} as const;

export type Suit = keyof typeof SUIT_PATHS;
