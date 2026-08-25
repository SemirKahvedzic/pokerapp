import * as React from 'react';

import { Badge } from '@/components/ui/badge';
import type { SessionStatus } from '@/generated/prisma/enums';

const STATUS = {
  DRAFT: { label: 'Not started', variant: 'muted' },
  ACTIVE: { label: 'In progress', variant: 'success' },
  PAUSED: { label: 'Paused', variant: 'warning' },
  COMPLETED: { label: 'Completed', variant: 'secondary' },
  CANCELLED: { label: 'Cancelled', variant: 'destructive' },
} as const;

export function SessionStatusBadge({ status }: { status: SessionStatus }) {
  const config = STATUS[status];
  return <Badge variant={config.variant}>{config.label}</Badge>;
}
