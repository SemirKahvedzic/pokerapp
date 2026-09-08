'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery } from '@tanstack/react-query';
import { AlertCircle, Plus, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import * as React from 'react';
import { useForm, useWatch } from 'react-hook-form';

import { PokerCard } from '@/components/planning-poker/poker-card';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { EstimationScaleType, SessionView, TimerMode } from '@/generated/prisma/enums';
import { ApiError, api } from '@/lib/api/client';
import type { IntegrationSummary } from '@/lib/services/integration.service';
import {
  CUSTOM_SCALE_LIMITS,
  SELECTABLE_SCALES,
  resolveScaleValues,
} from '@/lib/estimation/scales';
import type { SessionSnapshotDto } from '@/lib/session/dto';
import { createSessionSchema } from '@/lib/validation/session';
import type { z } from 'zod';

type FormValues = z.input<typeof createSessionSchema>;
type SubmitValues = z.output<typeof createSessionSchema>;

const TIMER_OPTIONS = [
  { value: TimerMode.COUNT_UP, label: 'Count up from zero' },
  { value: TimerMode.PER_STORY, label: 'Per-story countdown' },
  { value: TimerMode.NONE, label: 'No timer' },
] as const;

const PER_STORY_PRESETS = [60, 120, 300] as const;

/**
 * The two room layouts, drawn rather than described.
 *
 * A sentence about "a round table with everyone seated around it" is a
 * sentence; twelve divs in the shape of it is the thing itself, and the choice
 * is purely visual, so the preview is the honest control.
 */
const VIEWS = [
  {
    value: SessionView.STANDARD,
    label: 'Standard',
    description: 'The story above a row of cards. Works on any screen.',
  },
  {
    value: SessionView.TABLE,
    label: 'Round table',
    description: 'Everyone seated around the felt, cards dealt in front of them.',
  },
] as const;

/** A miniature of each layout: same shapes, no data. */
function ViewPreview({ view }: { view: SessionView }) {
  if (view === SessionView.TABLE) {
    return (
      <span
        aria-hidden="true"
        className="relative mt-2 block h-16 rounded-md bg-surface-sunken"
      >
        <span className="absolute inset-x-[22%] inset-y-[26%] rounded-[50%] border border-table-border bg-table" />
        {[0, 1, 2, 3, 4, 5].map((seat) => {
          const angle = Math.PI / 2 + (seat / 6) * Math.PI * 2;
          return (
            <span
              key={seat}
              className="absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-muted-foreground"
              style={{
                left: `${50 + 38 * Math.cos(angle)}%`,
                top: `${50 + 34 * Math.sin(angle)}%`,
              }}
            />
          );
        })}
      </span>
    );
  }

  return (
    <span
      aria-hidden="true"
      className="mt-2 flex h-16 flex-col justify-center gap-1.5 rounded-md bg-surface-sunken p-2"
    >
      <span className="h-2 w-2/3 rounded-full bg-muted-foreground/60" />
      <span className="flex gap-1">
        {[0, 1, 2, 3, 4].map((card) => (
          <span key={card} className="h-6 w-4 rounded-sm border border-border bg-table" />
        ))}
      </span>
    </span>
  );
}

export function CreateSessionForm({
  teams,
}: {
  teams: ReadonlyArray<{ id: string; name: string }>;
}) {
  const router = useRouter();
  const [formError, setFormError] = React.useState<string | null>(null);

  // Asked for once here so the tracker toggle can be hidden rather than shown
  // disabled: nothing on this page explains what a tracker is, and a control
  // that cannot be turned on is a question with one answer.
  const trackers = useQuery({
    queryKey: ['integrations'],
    queryFn: async () =>
      (await api.get<{ integrations: IntegrationSummary[] }>('/api/integrations'))
        .integrations,
  });
  const hasTracker = (trackers.data?.length ?? 0) > 0;
  const [customValues, setCustomValues] = React.useState<string[]>([
    '1',
    '2',
    '3',
    '5',
    '8',
  ]);
  const [customDraft, setCustomDraft] = React.useState('');

  const form = useForm<FormValues, unknown, SubmitValues>({
    resolver: zodResolver(createSessionSchema),
    defaultValues: {
      name: '',
      description: '',
      teamId: teams[0]?.id ?? null,
      scaleType: EstimationScaleType.FIBONACCI,
      autoReveal: true,
      pushEstimates: false,
      view: SessionView.STANDARD,
      allowObservers: true,
      anonymousVoting: false,
      allowGuests: true,
      timerMode: TimerMode.COUNT_UP,
      perStorySeconds: null,
      password: null,
    },
  });

  // One subscription to the whole form. useWatch is the memo-safe API;
  // form.watch() returns a function the React Compiler has to bail out on.
  const values = useWatch({ control: form.control });

  const scaleType = values.scaleType ?? EstimationScaleType.FIBONACCI;
  const timerMode = values.timerMode ?? TimerMode.COUNT_UP;
  const isCustom = scaleType === EstimationScaleType.CUSTOM;

  const previewValues = isCustom ? customValues : resolveScaleValues(scaleType);

  const mutation = useMutation({
    mutationFn: (values: SubmitValues) =>
      api.post<SessionSnapshotDto>('/api/sessions', {
        ...values,
        description: values.description?.trim() ? values.description : null,
        password: values.password?.trim() ? values.password : null,
        ...(isCustom ? { customScaleValues: customValues } : {}),
      }),
    onSuccess: (snapshot) => {
      router.push(`/session/${snapshot.session.code}`);
    },
    onError: (error: unknown) => {
      if (error instanceof ApiError) {
        for (const [path, message] of Object.entries(error.fieldErrors)) {
          form.setError(path as keyof FormValues, { message });
        }
        setFormError(error.issues.length > 0 ? null : error.message);
      } else {
        setFormError('Something went wrong. Please try again.');
      }
    },
  });

  const addCustomValue = () => {
    const value = customDraft.trim();
    if (!value || customValues.includes(value)) return;
    if (customValues.length >= CUSTOM_SCALE_LIMITS.maxValues) return;
    setCustomValues([...customValues, value]);
    setCustomDraft('');
  };

  return (
    <form
      className="space-y-6"
      onSubmit={form.handleSubmit((values) => {
        setFormError(null);
        mutation.mutate(values);
      })}
      noValidate
    >
      {formError ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <span>{formError}</span>
        </div>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Session details</CardTitle>
          <CardDescription>What the team is estimating, and who with.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="session-name">Session name</Label>
            <Input
              id="session-name"
              placeholder="Sprint 42 Planning"
              aria-invalid={!!form.formState.errors.name}
              {...form.register('name')}
            />
            {form.formState.errors.name ? (
              <p className="text-xs text-destructive">
                {form.formState.errors.name.message}
              </p>
            ) : null}
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="session-team">Team</Label>
            {teams.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                You are not in a team yet. The session will not be linked to one.
              </p>
            ) : (
              <Select
                value={values.teamId ?? 'none'}
                onValueChange={(value) =>
                  form.setValue('teamId', value === 'none' ? null : value)
                }
              >
                <SelectTrigger id="session-team">
                  <SelectValue placeholder="Select a team" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">No team</SelectItem>
                  {teams.map((team) => (
                    <SelectItem key={team.id} value={team.id}>
                      {team.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="session-description">Description</Label>
            <Textarea
              id="session-description"
              rows={3}
              placeholder="What are we sizing in this session?"
              aria-invalid={!!form.formState.errors.description}
              {...form.register('description')}
            />
            {/* The same missing slot as the password field had: this one only
                fails past 2000 characters, which is rare and would have been
                just as silent. */}
            {form.formState.errors.description ? (
              <p className="text-xs text-destructive">
                {form.formState.errors.description.message}
              </p>
            ) : null}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Estimation scale</CardTitle>
          <CardDescription>The deck everyone votes with.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-2 sm:grid-cols-2">
            {SELECTABLE_SCALES.map((scale) => {
              const selected = scaleType === scale.type;
              return (
                <button
                  key={scale.type}
                  type="button"
                  onClick={() => form.setValue('scaleType', scale.type)}
                  aria-pressed={selected}
                  className={`rounded-lg border p-3 text-left transition-colors ${
                    selected
                      ? 'border-primary bg-primary-subtle'
                      : 'border-border hover:bg-muted'
                  }`}
                >
                  <p className="text-sm font-medium">{scale.label}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {scale.description}
                  </p>
                </button>
              );
            })}
          </div>

          {isCustom ? (
            <div className="space-y-3 rounded-lg border border-border p-3">
              <Label htmlFor="custom-card">Your cards</Label>
              <div className="flex flex-wrap gap-1.5">
                {customValues.map((value) => (
                  <span
                    key={value}
                    className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2 py-1 text-sm"
                  >
                    {value}
                    <button
                      type="button"
                      onClick={() =>
                        setCustomValues(customValues.filter((entry) => entry !== value))
                      }
                      aria-label={`Remove ${value}`}
                      className="text-muted-foreground hover:text-destructive"
                    >
                      <X className="size-3" />
                    </button>
                  </span>
                ))}
              </div>
              <div className="flex gap-2">
                <Input
                  id="custom-card"
                  value={customDraft}
                  onChange={(event) => setCustomDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      addCustomValue();
                    }
                  }}
                  maxLength={CUSTOM_SCALE_LIMITS.maxValueLength}
                  placeholder="Add a card"
                />
                <Button type="button" variant="outline" onClick={addCustomValue}>
                  <Plus />
                  Add
                </Button>
              </div>
              {customValues.length < CUSTOM_SCALE_LIMITS.minValues ? (
                <p className="text-xs text-destructive">
                  Add at least {CUSTOM_SCALE_LIMITS.minValues} cards.
                </p>
              ) : null}
            </div>
          ) : null}

          <div>
            <p className="mb-2 text-xs tracking-wide text-muted-foreground uppercase">
              Preview
            </p>
            <div className="flex flex-wrap gap-1.5">
              {previewValues.map((value) => (
                <PokerCard key={value} value={value} size="sm" disabled />
              ))}
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Session view</CardTitle>
          <CardDescription>
            How the room looks. Voting is identical either way, and this cannot be changed
            once the session exists.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-2 sm:grid-cols-2">
            {VIEWS.map((option) => {
              const selected = (values.view ?? SessionView.STANDARD) === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => form.setValue('view', option.value)}
                  aria-pressed={selected}
                  className={`rounded-lg border p-3 text-left transition-colors ${
                    selected
                      ? 'border-primary bg-primary-subtle'
                      : 'border-border hover:bg-muted'
                  }`}
                >
                  <p className="text-sm font-medium">{option.label}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {option.description}
                  </p>
                  <ViewPreview view={option.value} />
                </button>
              );
            })}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>How the room behaves</CardTitle>
        </CardHeader>
        <CardContent className="space-y-1">
          <ToggleRow
            id="auto-reveal"
            label="Reveal automatically"
            description="Flip the cards as soon as everyone has voted."
            checked={values.autoReveal ?? true}
            onChange={(checked) => form.setValue('autoReveal', checked)}
          />
          {hasTracker ? (
            <>
              <Separator />
              <ToggleRow
                id="push-estimates"
                label="Write estimates to your tracker"
                description="When the session finishes, agreed estimates are written back to the linked issues."
                checked={values.pushEstimates ?? false}
                onChange={(checked) => form.setValue('pushEstimates', checked)}
              />
            </>
          ) : null}
          <Separator />
          <ToggleRow
            id="allow-observers"
            label="Allow observers"
            description="Let people watch without voting."
            checked={values.allowObservers ?? true}
            onChange={(checked) => form.setValue('allowObservers', checked)}
          />
          <Separator />
          <ToggleRow
            id="anonymous-voting"
            label="Anonymous voting"
            description="Show the values on reveal, but not who chose them."
            checked={values.anonymousVoting ?? false}
            onChange={(checked) => form.setValue('anonymousVoting', checked)}
          />
          <Separator />
          <ToggleRow
            id="allow-guests"
            label="Allow guests"
            description="Let people join with a name and the code, without an account."
            checked={values.allowGuests ?? true}
            onChange={(checked) => form.setValue('allowGuests', checked)}
          />

          <Separator />

          <div className="flex flex-col gap-2 py-3">
            <Label htmlFor="session-timer">Timer</Label>
            <Select
              value={timerMode}
              onValueChange={(value) => form.setValue('timerMode', value as TimerMode)}
            >
              <SelectTrigger id="session-timer">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TIMER_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {timerMode === TimerMode.PER_STORY ? (
              <div className="flex flex-wrap gap-2 pt-1">
                {PER_STORY_PRESETS.map((seconds) => (
                  <Button
                    key={seconds}
                    type="button"
                    size="sm"
                    variant={values.perStorySeconds === seconds ? 'default' : 'outline'}
                    onClick={() => form.setValue('perStorySeconds', seconds)}
                  >
                    {seconds / 60} min
                  </Button>
                ))}
                <Input
                  type="number"
                  inputMode="numeric"
                  min={15}
                  max={3600}
                  className="w-full sm:w-28"
                  placeholder="Custom (s)"
                  onChange={(event) =>
                    form.setValue(
                      'perStorySeconds',
                      event.target.value ? Number(event.target.value) : null,
                    )
                  }
                />
              </div>
            ) : null}
          </div>

          <Separator />

          <div className="space-y-2 py-3">
            <Label htmlFor="session-password">Session password (optional)</Label>
            <Input
              id="session-password"
              type="password"
              autoComplete="new-password"
              placeholder="Leave blank for no password"
              aria-invalid={!!form.formState.errors.password}
              {...form.register('password')}
            />
            {/*
              This field had no error slot at all, so a password too short to
              be accepted refused the submit, focused the field and said
              nothing - the same dead end as the blank field, from the other
              direction.
            */}
            {form.formState.errors.password ? (
              <p className="text-xs text-destructive">
                {form.formState.errors.password.message}
              </p>
            ) : null}
            <p className="text-xs text-muted-foreground">
              Anyone joining will have to enter this as well as the code.
            </p>
          </div>
        </CardContent>
      </Card>

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:flex-wrap">
        <Button
          type="submit"
          loading={mutation.isPending}
          disabled={isCustom && customValues.length < CUSTOM_SCALE_LIMITS.minValues}
        >
          Create session
        </Button>
        <Button type="button" variant="outline" onClick={() => router.back()}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function ToggleRow({
  id,
  label,
  description,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  description: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <div className="flex items-start justify-between gap-4 py-3">
      <div className="min-w-0">
        <Label htmlFor={id} className="cursor-pointer">
          {label}
        </Label>
        <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
      </div>
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
    </div>
  );
}
