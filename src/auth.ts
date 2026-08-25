import { PrismaAdapter } from '@auth/prisma-adapter';
import NextAuth, { type NextAuthConfig } from 'next-auth';
import type { Adapter, AdapterUser } from 'next-auth/adapters';
import Credentials from 'next-auth/providers/credentials';
import GitHub from 'next-auth/providers/github';
import Google from 'next-auth/providers/google';
import { z } from 'zod';

import { authConfig } from '@/auth.config';
import { GlobalRole } from '@/generated/prisma/enums';
import { authorizeGuest } from '@/lib/auth/guest';
import { fakeVerifyPassword, verifyPassword } from '@/lib/auth/password';
import { prisma } from '@/lib/db';
import { env } from '@/lib/env';

/**
 * Full Auth.js configuration (Node runtime only).
 *
 * Strategy is JWT because the Credentials provider requires it. The token is
 * treated purely as proof of identity: roles and account status are re-read
 * from the database on every authorized request, so a deactivated user loses
 * access immediately rather than when their token expires.
 */

/**
 * `name` is NOT NULL in our schema, but an OAuth profile can arrive without
 * one. Wrapping createUser keeps that from becoming a 500 on first sign-in.
 */
function adapterWithNameFallback(): Adapter {
  const base = PrismaAdapter(prisma);

  return {
    ...base,
    createUser: async (user) => {
      const fallback = user.email?.split('@')[0] ?? 'New user';
      const created = await base.createUser?.({
        ...user,
        name: user.name?.trim() || fallback,
      });
      return created as AdapterUser;
    },
  };
}

const passwordCredentialsSchema = z.object({
  email: z.email(),
  password: z.string().min(1),
});

const guestCredentialsSchema = z.object({
  code: z.string().min(1),
  displayName: z.string().min(1),
  password: z.string().optional(),
});

function oauthProviders(): NextAuthConfig['providers'] {
  const providers: NextAuthConfig['providers'] = [];
  const config = env();

  if (config.AUTH_GITHUB_ID && config.AUTH_GITHUB_SECRET) {
    providers.push(
      GitHub({
        clientId: config.AUTH_GITHUB_ID,
        clientSecret: config.AUTH_GITHUB_SECRET,
        allowDangerousEmailAccountLinking: false,
      }),
    );
  }

  if (config.AUTH_GOOGLE_ID && config.AUTH_GOOGLE_SECRET) {
    providers.push(
      Google({
        clientId: config.AUTH_GOOGLE_ID,
        clientSecret: config.AUTH_GOOGLE_SECRET,
        allowDangerousEmailAccountLinking: false,
      }),
    );
  }

  return providers;
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  adapter: adapterWithNameFallback(),
  secret: env().AUTH_SECRET,
  trustHost: env().AUTH_TRUST_HOST,
  providers: [
    ...oauthProviders(),

    Credentials({
      id: 'password',
      name: 'Email and password',
      credentials: {
        email: { label: 'Email', type: 'email' },
        password: { label: 'Password', type: 'password' },
      },
      authorize: async (raw) => {
        const parsed = passwordCredentialsSchema.safeParse(raw);
        if (!parsed.success) return null;

        const user = await prisma.user.findUnique({
          where: { email: parsed.data.email.toLowerCase() },
          select: {
            id: true,
            name: true,
            email: true,
            image: true,
            passwordHash: true,
            globalRole: true,
            isActive: true,
            isGuest: true,
          },
        });

        // Spend the same time on a missing account as on a real one, so
        // response timing does not disclose which emails are registered.
        if (!user?.passwordHash) {
          await fakeVerifyPassword();
          return null;
        }

        const valid = await verifyPassword(user.passwordHash, parsed.data.password);
        if (!valid) return null;
        // Checked after the hash comparison so a deactivated account is
        // indistinguishable from a wrong password.
        if (!user.isActive) return null;

        await prisma.user.update({
          where: { id: user.id },
          data: { lastActiveAt: new Date() },
        });

        return {
          id: user.id,
          name: user.name,
          email: user.email,
          image: user.image,
          globalRole: user.globalRole,
          isGuest: user.isGuest,
        };
      },
    }),

    Credentials({
      id: 'guest',
      name: 'Join as guest',
      credentials: {
        code: { label: 'Session code', type: 'text' },
        displayName: { label: 'Your name', type: 'text' },
        password: { label: 'Session password', type: 'password' },
      },
      authorize: async (raw) => {
        const parsed = guestCredentialsSchema.safeParse(raw);
        if (!parsed.success) return null;

        const guest = await authorizeGuest({
          code: parsed.data.code,
          displayName: parsed.data.displayName,
          password: parsed.data.password,
        });
        if (!guest) return null;

        return {
          id: guest.id,
          name: guest.name,
          email: null,
          image: null,
          globalRole: GlobalRole.MEMBER,
          isGuest: true,
        };
      },
    }),
  ],
  callbacks: {
    ...authConfig.callbacks,
    signIn: async ({ user }) => {
      if (!user.id) return true; // OAuth first-time sign-up, no row yet
      const record = await prisma.user.findUnique({
        where: { id: user.id },
        select: { isActive: true },
      });
      // A missing record means the adapter is mid-create during OAuth sign-up.
      return record?.isActive ?? true;
    },
  },
});
