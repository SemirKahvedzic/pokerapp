import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  /**
   * Packages that must stay outside the bundle and be required at runtime.
   *
   * `@node-rs/argon2` is a native `.node` binary - bundling it produces a
   * module that cannot be loaded, which would surface as a 500 on sign-in
   * rather than a build failure. `pg` resolves its optional native accelerator
   * with a dynamic require that bundlers rewrite incorrectly.
   *
   * Both work either way locally; this is insurance for the serverless build,
   * where the failure mode is a runtime error in production.
   */
  serverExternalPackages: ['@node-rs/argon2', 'pg', '@prisma/adapter-pg'],

  // Fail the build on a type error rather than shipping it. (Next 16 no
  // longer runs ESLint during the build, so linting is a CI step of its own.)
  typescript: { ignoreBuildErrors: false },

  // The app is behind auth and serves no public content.
  poweredByHeader: false,
};

export default nextConfig;
