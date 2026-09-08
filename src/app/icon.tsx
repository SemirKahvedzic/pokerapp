import { ImageResponse } from 'next/og';

import { SUIT_PATHS } from '@/lib/suit-paths';

/**
 * Favicon. The app had none, so a browser tab showed the globe placeholder -
 * which is also what a search result and a bookmark showed.
 *
 * Generated from the same spade and the same brand violet as the sign-in
 * wordmark, so the three cannot drift.
 */

export const size = { width: 64, height: 64 };
export const contentType = 'image/png';

export default function Icon() {
  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: 14,
        backgroundColor: '#6d5cf6',
      }}
    >
      <svg width="42" height="42" viewBox="0 0 24 24" fill="#ffffff">
        <path d={SUIT_PATHS.spade} />
      </svg>
    </div>,
    size,
  );
}
