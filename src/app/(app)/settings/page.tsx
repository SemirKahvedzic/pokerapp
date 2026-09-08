import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

import { ProfileSettings } from '@/components/settings/profile-settings';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { getActor } from '@/lib/api/actor';
import { pageMetadata } from '@/lib/seo';
import Link from 'next/link';
import { Plug } from 'lucide-react';

export const metadata: Metadata = pageMetadata({
  title: 'Settings',
  description: 'Your profile and how the app looks.',
  path: '/settings',
});

export default async function SettingsPage() {
  const actor = await getActor();
  if (!actor) redirect('/login');

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Your profile and how the app looks.
        </p>
      </header>

      <ProfileSettings
        profile={{
          name: actor.name,
          email: actor.email,
          image: actor.image,
          globalRole: actor.globalRole,
        }}
      />

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle>Integrations</CardTitle>
              <CardDescription className="mt-1">
                Connect Jira to import issues and push agreed estimates back.
              </CardDescription>
            </div>
            <Button variant="outline" asChild>
              <Link href="/settings/integrations">
                <Plug />
                Manage
              </Link>
            </Button>
          </div>
        </CardHeader>
        <CardContent />
      </Card>
    </div>
  );
}
