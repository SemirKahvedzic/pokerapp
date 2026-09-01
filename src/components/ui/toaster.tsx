'use client';

import { useTheme } from 'next-themes';
import * as React from 'react';
import { Toaster as SonnerToaster } from 'sonner';

/**
 * Toasts.
 *
 * Bottom-right is right on a laptop and wrong on a phone: the room pins the
 * deck to the bottom of the screen, so a toast landing there covers the cards
 * it is telling you about. Below `sm` the toasts move to the top instead,
 * where nothing is anchored.
 */
const MOBILE_QUERY = '(max-width: 639px)';

function useIsNarrow(): boolean {
  // `false` on the server and on the first client render, so the markup
  // matches; the effect corrects it before anything can be shown.
  const [narrow, setNarrow] = React.useState(false);

  React.useEffect(() => {
    const query = window.matchMedia(MOBILE_QUERY);
    const sync = () => setNarrow(query.matches);
    sync();
    query.addEventListener('change', sync);
    return () => query.removeEventListener('change', sync);
  }, []);

  return narrow;
}

export function Toaster() {
  const { resolvedTheme } = useTheme();
  const narrow = useIsNarrow();

  return (
    <SonnerToaster
      theme={resolvedTheme === 'dark' ? 'dark' : 'light'}
      position={narrow ? 'top-center' : 'bottom-right'}
      // Clear of the notch at the top and the home indicator at the bottom.
      mobileOffset={{
        top: 'calc(env(safe-area-inset-top) + 0.75rem)',
        bottom: 'calc(env(safe-area-inset-bottom) + 0.75rem)',
        left: 'max(0.75rem, env(safe-area-inset-left))',
        right: 'max(0.75rem, env(safe-area-inset-right))',
      }}
      closeButton
      richColors
      toastOptions={{
        classNames: {
          toast: 'rounded-lg border border-border shadow-overlay',
        },
      }}
    />
  );
}

export { toast } from 'sonner';
