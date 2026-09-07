'use client';

import { useMutation } from '@tanstack/react-query';
import { Monitor, Moon, Sun } from 'lucide-react';
import { useTheme } from 'next-themes';
import { useRouter } from 'next/navigation';
import * as React from 'react';

import { UserAvatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from '@/components/ui/toaster';
import { useIsHydrated } from '@/hooks/use-is-hydrated';
import { GlobalRole } from '@/generated/prisma/enums';
import { ApiError, api } from '@/lib/api/client';
import { PASSWORD_RULES } from '@/lib/auth/constants';

const THEMES = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'system', label: 'System', icon: Monitor },
] as const;

export function ProfileSettings({
  profile,
}: {
  profile: {
    name: string;
    email: string | null;
    image: string | null;
    globalRole: GlobalRole;
  };
}) {
  const router = useRouter();
  const { theme, setTheme } = useTheme();
  const mounted = useIsHydrated();

  const [name, setName] = React.useState(profile.name);
  const [currentPassword, setCurrentPassword] = React.useState('');
  const [newPassword, setNewPassword] = React.useState('');

  const updateProfile = useMutation({
    mutationFn: () => api.patch('/api/users/me', { name }),
    onSuccess: () => {
      toast.success('Profile updated');
      router.refresh();
    },
    onError: (error: unknown) => {
      toast.error(
        error instanceof ApiError ? error.message : 'Could not save your profile.',
      );
    },
  });

  const changePassword = useMutation({
    mutationFn: () =>
      api.post('/api/users/me/password', { currentPassword, newPassword }),
    onSuccess: () => {
      setCurrentPassword('');
      setNewPassword('');
      toast.success('Password changed');
    },
    onError: (error: unknown) => {
      toast.error(
        error instanceof ApiError ? error.message : 'Could not change your password.',
      );
    },
  });

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Profile</CardTitle>
          <CardDescription>How you appear to the rest of the team.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center gap-4">
            <UserAvatar name={profile.name} image={profile.image} className="size-14" />
            <div className="min-w-0">
              <p className="truncate font-medium">{profile.name}</p>
              <p className="truncate text-sm text-muted-foreground">{profile.email}</p>
              {profile.globalRole === GlobalRole.ADMIN ? (
                <Badge variant="info" className="mt-1">
                  Administrator
                </Badge>
              ) : null}
            </div>
          </div>

          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              updateProfile.mutate();
            }}
          >
            <div className="space-y-2">
              <Label htmlFor="profile-name">Display name</Label>
              <Input
                id="profile-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                required
              />
            </div>
            <Button
              type="submit"
              loading={updateProfile.isPending}
              disabled={name.trim() === profile.name || name.trim().length < 2}
            >
              Save changes
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Appearance</CardTitle>
          <CardDescription>
            The room is designed for dark mode - it reads better on a projector - so that
            is what you start with. Light and System are remembered per browser.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-2 sm:grid-cols-3">
            {THEMES.map((option) => {
              const selected = mounted && theme === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setTheme(option.value)}
                  aria-pressed={selected}
                  className={`flex items-center gap-2 rounded-lg border p-3 text-sm transition-colors ${
                    selected
                      ? 'border-primary bg-primary-subtle'
                      : 'border-border hover:bg-muted'
                  }`}
                >
                  <option.icon className="size-4" />
                  {option.label}
                </button>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {profile.email ? (
        <Card>
          <CardHeader>
            <CardTitle>Password</CardTitle>
            <CardDescription>
              At least {PASSWORD_RULES.minLength} characters.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form
              className="space-y-3"
              onSubmit={(event) => {
                event.preventDefault();
                changePassword.mutate();
              }}
            >
              <div className="space-y-2">
                <Label htmlFor="current-password">Current password</Label>
                <Input
                  id="current-password"
                  type="password"
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(event) => setCurrentPassword(event.target.value)}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="new-password">New password</Label>
                <Input
                  id="new-password"
                  type="password"
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(event) => setNewPassword(event.target.value)}
                  minLength={PASSWORD_RULES.minLength}
                  required
                />
              </div>
              <Button
                type="submit"
                loading={changePassword.isPending}
                disabled={
                  currentPassword.length === 0 ||
                  newPassword.length < PASSWORD_RULES.minLength
                }
              >
                Change password
              </Button>
            </form>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
