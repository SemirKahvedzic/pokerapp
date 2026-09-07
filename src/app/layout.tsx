import type { Metadata, Viewport } from 'next';
import { Inter } from 'next/font/google';
import type { ReactNode } from 'react';

import { Providers } from '@/components/providers';
import { DEFAULT_THEME, THEME_COLORS } from '@/lib/theme';

import './globals.css';

/**
 * Inter is self-hosted by next/font at build time, so the running app makes
 * no request to Google and works on a locked-down internal network.
 */
const inter = Inter({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-inter',
});

export const metadata: Metadata = {
  title: {
    default: 'Roarington Poker',
    template: '%s · Roarington Poker',
  },
  description:
    'Run fast, focused Planning Poker sessions for your engineering team - hidden voting, live reveals and a record of every estimate.',
  applicationName: 'Roarington Poker',
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  /**
   * Shrink the layout viewport when the on-screen keyboard opens rather than
   * letting it slide over the page. Without this, typing a story title on a
   * phone hides the dialog's own buttons behind the keyboard.
   *
   * Deliberately no `maximumScale`/`userScalable`: pinch-zoom is how people
   * with low vision read a dense table, and taking it away is never worth the
   * accidental-zoom it prevents.
   */
  interactiveWidget: 'resizes-content',
  /*
   * One value, not a `prefers-color-scheme` pair: the theme is a choice
   * stored per browser rather than the operating system's setting, so the
   * pair would have described a page that is not on screen. `ThemeColorMeta`
   * rewrites this when the visitor picks a theme.
   */
  themeColor: THEME_COLORS[DEFAULT_THEME],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    /*
     * The default theme is on the server-rendered markup too. next-themes
     * swaps the class before first paint anyway, but this way the very first
     * frame - and a visit with JavaScript still loading - is the dark page
     * the visitor is meant to land on rather than a white flash.
     */
    <html
      lang="en"
      suppressHydrationWarning
      className={`${inter.variable} ${DEFAULT_THEME}`}
    >
      <body className="min-h-dvh bg-background font-sans text-foreground antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
