/**
 * The decoration behind every page.
 *
 * Three layers, back to front: a glow bleeding in from the left and right
 * edges, a tiled field of the four card suits, and a couple of oversized
 * playing cards fanned into the corners. None of it is interactive and none
 * of it is content, so the whole thing is inert and hidden from assistive
 * technology.
 *
 * Everything is driven by the `--backdrop-*` tokens in `globals.css`, which
 * is where the two themes are reconciled - the dark page carries a stronger
 * glow than the light one at the same perceived weight.
 *
 * Nothing here animates. A drifting background is charming for ten seconds
 * and then it is a distraction in a room where eight people are trying to
 * agree on a number.
 */

import { SUIT_PATHS } from '@/lib/suit-paths';

/** One tile of the suit field, in SVG user units (so, in CSS pixels). */
const TILE = 340;

export function PageBackdrop() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 overflow-hidden print:hidden"
    >
      {/*
        The glows are ellipses whose centres sit outside the viewport, so what
        reaches the page is only their outer falloff - a wash along the edge
        rather than a spotlight. They are pulled further out below `sm`, where
        there is no margin to spare beside the content.
      */}
      <div className="absolute -left-[45%] -top-[20%] h-[140%] w-[90%] bg-[radial-gradient(closest-side,var(--backdrop-glow),transparent)] sm:-left-[22%] sm:w-[55%]" />
      <div className="absolute -bottom-[20%] -right-[45%] h-[140%] w-[90%] bg-[radial-gradient(closest-side,var(--backdrop-glow-alt),transparent)] sm:-right-[22%] sm:w-[55%]" />

      <svg
        className="absolute inset-0 size-full text-[var(--backdrop-ink)] opacity-[var(--backdrop-ink-opacity)]"
        fill="currentColor"
        aria-hidden="true"
        focusable="false"
      >
        <defs>
          {/* Each suit is drawn in a 24-unit box, so one scale factor sizes any
              of them. The Open Graph image draws the same four paths. */}
          {Object.entries(SUIT_PATHS).map(([suit, path]) => (
            <path key={suit} id={`backdrop-${suit}`} d={path} />
          ))}

          {/*
            The tile is rotated as a whole rather than square to the viewport:
            a square lattice of anything reads as wallpaper, and the tilt is
            enough to stop the eye finding the repeat.
          */}
          <pattern
            id="backdrop-suits"
            patternUnits="userSpaceOnUse"
            width={TILE}
            height={TILE}
            patternTransform="rotate(-9)"
          >
            {/* Four large suits, one per quadrant, each turned a little. */}
            <use
              href="#backdrop-spade"
              transform="translate(18 14) scale(2.3) rotate(-13 12 12)"
            />
            <use
              href="#backdrop-heart"
              transform="translate(146 40) scale(1.8) rotate(17 12 12)"
            />
            <use
              href="#backdrop-club"
              transform="translate(46 128) scale(2) rotate(-7 12 12)"
            />
            <use
              href="#backdrop-diamond"
              transform="translate(166 148) scale(1.6) rotate(21 12 12)"
            />

            {/* Two half-size strays, off the quadrant grid, to break the rhythm. */}
            <use
              href="#backdrop-heart"
              transform="translate(112 196) scale(0.95) rotate(-24 12 12)"
            />
            <use
              href="#backdrop-spade"
              transform="translate(206 96) scale(0.85) rotate(11 12 12)"
            />
          </pattern>
        </defs>

        <rect width="100%" height="100%" fill="url(#backdrop-suits)" />
      </svg>

      {/*
        Two fanned pairs of cards, cropped by the corners they sit in. Both
        pairs are on the right because the app shell's sidebar owns the left
        gutter on every signed-in page, and a card behind it is a card nobody
        sees. They are the one element here with a recognisable silhouette, so
        they only appear from `md` up - on a phone the content already fills
        the screen and anything behind it just crowds the text.
      */}
      <div className="hidden md:block">
        <div className="absolute -bottom-32 -right-24 h-[26rem] w-[17rem] rotate-[26deg] rounded-[2rem] border border-[var(--backdrop-line)] bg-[var(--backdrop-card)]" />
        <div className="absolute -bottom-40 right-8 h-[26rem] w-[17rem] rotate-[11deg] rounded-[2rem] border border-[var(--backdrop-line)] bg-[var(--backdrop-card)]" />
        <div className="absolute -right-24 -top-32 h-[24rem] w-[16rem] rotate-[19deg] rounded-[2rem] border border-[var(--backdrop-line)] bg-[var(--backdrop-card)]" />
        <div className="absolute -top-40 right-16 h-[24rem] w-[16rem] rotate-[34deg] rounded-[2rem] border border-[var(--backdrop-line)] bg-[var(--backdrop-card)]" />
      </div>
    </div>
  );
}
