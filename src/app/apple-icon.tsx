import { ImageResponse } from 'next/og';

import { SUIT_PATHS } from '@/lib/suit-paths';

/**
 * The icon iOS uses when the app is added to a home screen. Square and
 * unrounded - the system applies its own mask, and a corner radius baked in
 * here would be clipped twice.
 */

export const size = { width: 180, height: 180 };
export const contentType = 'image/png';

export default function AppleIcon() {
  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#6d5cf6',
      }}
    >
      <svg width="116" height="116" viewBox="0 0 24 24" fill="#ffffff">
        <path d={SUIT_PATHS.spade} />
      </svg>
    </div>,
    size,
  );
}
