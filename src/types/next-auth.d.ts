import type { GlobalRole } from '@/generated/prisma/enums';

/**
 * Auth.js module augmentation.
 *
 * The token carries identity only. Authorization is always re-read from the
 * database on the server (see `requireActor`), so deactivating a user or
 * changing their role takes effect immediately instead of waiting for the
 * JWT to expire.
 */

declare module 'next-auth' {
  interface Session {
    user: {
      id: string;
      name: string;
      email?: string | null;
      image?: string | null;
      globalRole: GlobalRole;
      isGuest: boolean;
    };
  }

  interface User {
    globalRole?: GlobalRole;
    isGuest?: boolean;
  }
}

/**
 * `next-auth/jwt` only re-exports `@auth/core/jwt`, and augmenting a
 * re-export has no effect - the declaration has to target the module that
 * actually declares the interface.
 */
declare module '@auth/core/jwt' {
  interface JWT {
    id: string;
    globalRole: GlobalRole;
    isGuest: boolean;
  }
}

declare module 'next-auth/jwt' {
  interface JWT {
    id: string;
    globalRole: GlobalRole;
    isGuest: boolean;
  }
}

export {};
