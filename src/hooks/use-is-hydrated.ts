'use client';

import { useSyncExternalStore } from 'react';

/** No external store to watch - the value only ever differs by environment. */
const subscribe = () => () => {};

/**
 * True once the client has hydrated, false during server render.
 *
 * Used by anything whose correct output depends on the browser (the resolved
 * theme, for example). `useSyncExternalStore` is the right tool because it
 * gives React a *server snapshot* directly, rather than rendering the wrong
 * thing and then correcting it with a setState inside an effect - which
 * causes a second render pass on every mount.
 */
export function useIsHydrated(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}
