import { ImageResponse } from 'next/og';

import { OG_IMAGE, OG_IMAGE_ALT, SITE_NAME, SITE_TAGLINE } from '@/lib/seo';
import { SUIT_PATHS } from '@/lib/suit-paths';

/**
 * The image Slack, Teams, LinkedIn and X show when a link to the app is
 * pasted. Generated rather than committed as a PNG: the wordmark, the tagline
 * and the palette all live in code already, and a hand-exported picture is the
 * first thing to go stale after a rename.
 *
 * It renders through satori, which is not a browser - flex only, no shorthand
 * `background`, `<path>` and little other SVG, and only the font Next.js
 * bundles. So the type here leans on size and colour for hierarchy rather than
 * on a weight that the bundled font may not have.
 *
 * Dark, because that is the theme the app opens on, and 1200x630 because it is
 * the one aspect ratio every unfurler crops predictably.
 */

export const alt = OG_IMAGE_ALT;
export const size = { width: OG_IMAGE.width, height: OG_IMAGE.height };
export const contentType = 'image/png';

/** The fanned hand in the corner. Values from the Fibonacci deck. */
const HAND = [
  { label: '3', suit: 'diamond', rotate: -16, right: 314, bottom: -22 },
  { label: '5', suit: 'heart', rotate: -4, right: 166, bottom: -52 },
  { label: '8', suit: 'spade', rotate: 9, right: 18, bottom: -30 },
] as const;

/** Suits loose in the background, well under the text in weight. */
const STRAY = [
  { suit: 'club', size: 132, left: 792, top: 54, opacity: 0.1 },
  { suit: 'diamond', size: 74, left: 1052, top: 214, opacity: 0.08 },
  { suit: 'heart', size: 58, left: 62, top: 470, opacity: 0.07 },
  { suit: 'spade', size: 96, left: 640, top: 300, opacity: 0.06 },
] as const;

function Suit({
  suit,
  size: box,
  fill,
}: {
  suit: keyof typeof SUIT_PATHS;
  size: number;
  fill: string;
}) {
  return (
    <svg width={box} height={box} viewBox="0 0 24 24" fill={fill}>
      <path d={SUIT_PATHS[suit]} />
    </svg>
  );
}

export default function OpenGraphImage() {
  return new ImageResponse(
    <div
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        overflow: 'hidden',
        padding: 76,
        backgroundColor: '#14151f',
        backgroundImage:
          'radial-gradient(900px 620px at 4% -14%, rgba(126,110,246,0.34), rgba(20,21,31,0) 68%), radial-gradient(820px 560px at 104% 112%, rgba(64,150,190,0.24), rgba(20,21,31,0) 66%)',
        color: '#f4f4f8',
        fontFamily: 'sans-serif',
      }}
    >
      {STRAY.map((item) => (
        <div
          key={`${item.suit}-${item.left}`}
          style={{
            position: 'absolute',
            left: item.left,
            top: item.top,
            display: 'flex',
            opacity: item.opacity,
          }}
        >
          <Suit suit={item.suit} size={item.size} fill="#c9c6ff" />
        </div>
      ))}

      {HAND.map((card) => (
        <div
          key={card.label}
          style={{
            position: 'absolute',
            right: card.right,
            bottom: card.bottom,
            width: 208,
            height: 292,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            padding: 22,
            borderRadius: 26,
            border: '2px solid rgba(190,186,255,0.22)',
            backgroundColor: '#1d1e2c',
            transform: `rotate(${card.rotate}deg)`,
          }}
        >
          <div style={{ display: 'flex', fontSize: 44, color: '#dcdaff' }}>
            {card.label}
          </div>
          {/* Centred rather than tucked into a corner: the cards overlap by a
              third of their width, and a right-aligned suit vanishes under the
              next card. */}
          <div
            style={{
              display: 'flex',
              flex: 1,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Suit suit={card.suit} size={74} fill="#8a7dff" />
          </div>
        </div>
      ))}

      <div style={{ display: 'flex', alignItems: 'center', gap: 22 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: 78,
            height: 78,
            borderRadius: 22,
            backgroundColor: '#6d5cf6',
          }}
        >
          <Suit suit="spade" size={44} fill="#ffffff" />
        </div>
        <div style={{ display: 'flex', fontSize: 42, letterSpacing: -0.6 }}>
          {SITE_NAME}
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        <div
          style={{
            display: 'flex',
            maxWidth: 596,
            fontSize: 74,
            lineHeight: 1.06,
            letterSpacing: -2.2,
          }}
        >
          {SITE_TAGLINE}
        </div>
        <div style={{ display: 'flex', maxWidth: 566, fontSize: 31, color: '#a8a6c4' }}>
          Hidden voting, live reveals and a record of every estimate.
        </div>
      </div>
    </div>,
    size,
  );
}
