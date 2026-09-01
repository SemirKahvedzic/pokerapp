import { Spade } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';

/**
 * Sign-in shell. Deliberately chrome-free: no navigation to get lost in,
 * and the same layout for every credential flow.
 */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-surface-sunken">
      <header className="gutter-x py-6 [--gutter:1.5rem]">
        <Link
          href="/"
          className="inline-flex items-center gap-2 rounded font-semibold tracking-tight"
        >
          <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Spade className="size-4" />
          </span>
          Roarington Poker
        </Link>
      </header>

      <main className="gutter-b gutter-x flex flex-1 items-center justify-center [--gutter-b:4rem]">
        <div className="w-full max-w-sm">{children}</div>
      </main>
    </div>
  );
}
