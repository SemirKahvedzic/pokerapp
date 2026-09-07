'use client';

import { useMutation } from '@tanstack/react-query';
import { ArrowRight, Check } from 'lucide-react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import * as React from 'react';

import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/toaster';
import { ApiError, api } from '@/lib/api/client';

/**
 * The accept step, for someone who is already signed in.
 *
 * Joining is a button rather than something the page does on arrival: opening
 * a link should never be what changes your memberships, and a preview that
 * quietly acts is the kind of surprise that makes people distrust a link.
 */
export function AcceptInviteCard({
  token,
  teamName,
  alreadyMember,
}: {
  token: string;
  teamName: string;
  alreadyMember: boolean;
}) {
  const router = useRouter();

  const accept = useMutation({
    mutationFn: () => api.post('/api/teams/invites/accept', { token }),
    onSuccess: () => {
      toast.success(`You are in ${teamName}`);
      router.push('/teams');
      router.refresh();
    },
    onError: (error: unknown) => {
      toast.error(
        error instanceof ApiError ? error.message : 'Could not join that team.',
      );
    },
  });

  if (alreadyMember) {
    return (
      <div className="space-y-2">
        <p className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
          <Check className="size-4 text-success" aria-hidden="true" />
          You are already in this team.
        </p>
        <Button asChild variant="outline" className="w-full">
          <Link href="/teams">Go to your teams</Link>
        </Button>
      </div>
    );
  }

  return (
    <Button className="w-full" loading={accept.isPending} onClick={() => accept.mutate()}>
      Join {teamName}
      <ArrowRight />
    </Button>
  );
}
