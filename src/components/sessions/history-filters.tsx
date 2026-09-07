'use client';

import { Search, X } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import * as React from 'react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { SessionStatus } from '@/generated/prisma/enums';

const STATUS_OPTIONS = [
  { value: SessionStatus.COMPLETED, label: 'Completed' },
  { value: SessionStatus.ACTIVE, label: 'In progress' },
  { value: SessionStatus.DRAFT, label: 'Not started' },
  { value: SessionStatus.CANCELLED, label: 'Cancelled' },
] as const;

const ALL = 'all';

/**
 * Filters drive the URL rather than local state, so a filtered view can be
 * bookmarked and shared, and the server does the querying.
 */
export function HistoryFilters({
  teams,
}: {
  teams: ReadonlyArray<{ id: string; name: string }>;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const [search, setSearch] = React.useState(searchParams.get('search') ?? '');

  const setParam = (key: string, value: string | null) => {
    const params = new URLSearchParams(searchParams.toString());
    if (value === null || value === ALL || value === '') {
      params.delete(key);
    } else {
      params.set(key, value);
    }
    // A changed filter always returns to the first page.
    params.delete('page');
    router.push(`${pathname}?${params.toString()}`);
  };

  const hasFilters = ['status', 'teamId', 'search'].some((key) => searchParams.has(key));

  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        setParam('search', search);
      }}
    >
      {/*
       * Every field on this row stacks with `flex flex-col gap-1.5`, not
       * `space-y-1.5`. Inside a form, Radix renders a hidden native select
       * after the trigger to carry the value, and Tailwind v4 hangs the
       * `space-y` margin on `:not(:last-child)` - so the trigger stopped
       * being the last child and picked up a trailing 6px. That made the
       * two selects sit 6px above the search field and the Apply button.
       * A gap belongs to the container and cannot be stolen this way.
       */}
      <div className="flex w-full flex-col gap-1.5 sm:min-w-48 sm:flex-1">
        <Label htmlFor="history-search">Search</Label>
        <div className="relative">
          <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            id="history-search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Session name or code"
            className="pl-8"
          />
        </div>
      </div>

      <div className="flex w-[calc(50%-0.375rem)] flex-col gap-1.5 sm:w-44">
        <Label htmlFor="history-status">Status</Label>
        <Select
          value={searchParams.get('status') ?? SessionStatus.COMPLETED}
          onValueChange={(value) => setParam('status', value)}
        >
          <SelectTrigger id="history-status">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Any status</SelectItem>
            {STATUS_OPTIONS.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {teams.length > 0 ? (
        <div className="flex w-[calc(50%-0.375rem)] flex-col gap-1.5 sm:w-44">
          <Label htmlFor="history-team">Team</Label>
          <Select
            value={searchParams.get('teamId') ?? ALL}
            onValueChange={(value) => setParam('teamId', value)}
          >
            <SelectTrigger id="history-team">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All teams</SelectItem>
              {teams.map((team) => (
                <SelectItem key={team.id} value={team.id}>
                  {team.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ) : null}

      <Button type="submit" variant="outline" className="flex-1 sm:flex-none">
        Apply
      </Button>

      {hasFilters ? (
        <Button
          type="button"
          variant="ghost"
          onClick={() => router.push(pathname)}
          className="flex-1 sm:flex-none"
        >
          <X />
          Clear
        </Button>
      ) : null}
    </form>
  );
}
