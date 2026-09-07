'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider, useTheme } from 'next-themes';
import * as React from 'react';

import { TooltipProvider } from '@/components/ui/tooltip';
import { DEFAULT_THEME, THEME_COLORS } from '@/lib/theme';

import { Toaster } from './ui/toaster';

/**
 * Client providers.
 *
 * The QueryClient is created inside state rather than at module scope: a
 * module-level client would be shared between users on the server and leak
 * one person's cached session data into another's render.
 */
function makeQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        // The session room is pushed to over SSE, so background refetching
        // would only duplicate work. Screens that need freshness ask for it.
        staleTime: 30_000,
        refetchOnWindowFocus: false,
        retry: (failureCount, error) => {
          // Never retry a 4xx: the answer will not change.
          const status = (error as { status?: number }).status;
          if (typeof status === 'number' && status >= 400 && status < 500) return false;
          return failureCount < 2;
        },
      },
      mutations: { retry: 0 },
    },
  });
}

/**
 * Keeps the `theme-color` meta in step with the theme in use.
 *
 * It tints the browser chrome around the page on a phone. The tag cannot
 * be media-scoped to `prefers-color-scheme` any more, because the theme no
 * longer follows the operating system by default - a light phone showing
 * the dark app would have had a white address bar above a dark page.
 */
function ThemeColorMeta() {
  const { resolvedTheme } = useTheme();

  React.useEffect(() => {
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (!meta) return;
    meta.content = resolvedTheme === 'light' ? THEME_COLORS.light : THEME_COLORS.dark;
  }, [resolvedTheme]);

  return null;
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = React.useState(makeQueryClient);

  return (
    /*
     * Dark is the default rather than the operating system's setting: the
     * room is designed for it, and a projector in a lit meeting room is the
     * screen this app is read from. `enableSystem` stays on, so Light and
     * System are both a click away and whichever is chosen is remembered.
     */
    <ThemeProvider
      attribute="class"
      defaultTheme={DEFAULT_THEME}
      enableSystem
      disableTransitionOnChange
    >
      <QueryClientProvider client={queryClient}>
        <TooltipProvider delayDuration={300}>
          <ThemeColorMeta />
          {children}
          <Toaster />
        </TooltipProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}
