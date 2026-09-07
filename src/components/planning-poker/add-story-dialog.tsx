'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import * as React from 'react';
import { useForm, useWatch } from 'react-hook-form';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/components/ui/toaster';
import { sessionQueryKey } from '@/hooks/use-session-stream';
import { StoryPriority } from '@/generated/prisma/enums';
import { ApiError, api } from '@/lib/api/client';
import {
  createStorySchema,
  type CreateStoryFormValues,
  type CreateStoryInput,
} from '@/lib/validation/story';

const PRIORITIES = [
  { value: StoryPriority.HIGHEST, label: 'Highest' },
  { value: StoryPriority.HIGH, label: 'High' },
  { value: StoryPriority.MEDIUM, label: 'Medium' },
  { value: StoryPriority.LOW, label: 'Low' },
  { value: StoryPriority.LOWEST, label: 'Lowest' },
] as const;

export function AddStoryDialog({
  sessionId,
  trigger,
}: {
  sessionId: string;
  trigger?: React.ReactNode;
}) {
  const [open, setOpen] = React.useState(false);
  const queryClient = useQueryClient();

  const form = useForm<CreateStoryFormValues, unknown, CreateStoryInput>({
    resolver: zodResolver(createStorySchema),
    defaultValues: {
      title: '',
      description: '',
      priority: StoryPriority.MEDIUM,
      labels: [],
      externalKey: '',
    },
  });

  const mutation = useMutation({
    mutationFn: (values: CreateStoryInput) =>
      api.post(`/api/sessions/${sessionId}/stories`, {
        ...values,
        // Empty optional strings mean "not set", not "set to empty".
        description: values.description?.trim() ? values.description : null,
        externalKey: values.externalKey?.trim() ? values.externalKey : null,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: sessionQueryKey(sessionId) });
      form.reset();
      setOpen(false);
      toast.success('Story added');
    },
    onError: (error: unknown) => {
      toast.error(error instanceof ApiError ? error.message : 'Could not add the story.');
    },
  });

  // useWatch rather than form.watch(): it subscribes to one field and is
  // safe to memoise, which form.watch() is not.
  const labelsValue = useWatch({ control: form.control, name: 'labels' }) ?? [];
  const priorityValue =
    useWatch({ control: form.control, name: 'priority' }) ?? StoryPriority.MEDIUM;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button size="sm">
            <Plus />
            Add story
          </Button>
        )}
      </DialogTrigger>

      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add a story</DialogTitle>
          <DialogDescription>
            Give the team enough context to estimate it without opening another tab.
          </DialogDescription>
        </DialogHeader>

        <form
          className="space-y-4"
          onSubmit={form.handleSubmit((values) => mutation.mutate(values))}
          noValidate
        >
          <div className="space-y-2">
            <Label htmlFor="story-title">Title</Label>
            <Input
              id="story-title"
              placeholder="Implement password reset flow"
              aria-invalid={!!form.formState.errors.title}
              {...form.register('title')}
            />
            {form.formState.errors.title ? (
              <p className="text-xs text-destructive">
                {form.formState.errors.title.message}
              </p>
            ) : null}
          </div>

          <div className="space-y-2">
            <Label htmlFor="story-description">Description</Label>
            <Textarea
              id="story-description"
              rows={4}
              placeholder="Users should be able to request a reset email and create a new password."
              {...form.register('description')}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="story-key">Issue key</Label>
              <Input
                id="story-key"
                placeholder="PROJ-123"
                {...form.register('externalKey')}
              />
            </div>

            <div className="flex flex-col gap-2">
              <Label htmlFor="story-priority">Priority</Label>
              <Select
                value={priorityValue}
                onValueChange={(value) =>
                  form.setValue('priority', value as CreateStoryFormValues['priority'])
                }
              >
                <SelectTrigger id="story-priority">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PRIORITIES.map((priority) => (
                    <SelectItem key={priority.value} value={priority.value}>
                      {priority.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="story-labels">Labels</Label>
            <Input
              id="story-labels"
              placeholder="authentication, backend"
              defaultValue={labelsValue.join(', ')}
              onChange={(event) =>
                form.setValue(
                  'labels',
                  event.target.value
                    .split(',')
                    .map((label) => label.trim())
                    .filter(Boolean),
                )
              }
            />
            <p className="text-xs text-muted-foreground">Separate labels with commas.</p>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={mutation.isPending}>
              Add story
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
