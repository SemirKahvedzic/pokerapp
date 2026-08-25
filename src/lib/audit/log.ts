import type { Prisma } from '@/generated/prisma/client';

import { prisma, type PrismaTransaction } from '../db';
import type { AuditAction, AuditEntityType } from './actions';

/**
 * Audit logging.
 *
 * WHAT MUST NEVER BE LOGGED HERE: passwords or hashes, API tokens, and vote
 * values before their round is revealed. A "vote submitted" entry records
 * *that* someone voted, because the value would otherwise sit in a table that
 * outlives the reveal and defeats hidden voting.
 */

export interface AuditEntry {
  readonly actorId: string | null;
  readonly action: AuditAction;
  readonly entityType: AuditEntityType;
  readonly entityId?: string | null;
  readonly sessionId?: string | null;
  readonly metadata?: Record<string, unknown>;
  readonly ipAddress?: string | null;
  readonly userAgent?: string | null;
}

function toData(entry: AuditEntry): Prisma.AuditLogUncheckedCreateInput {
  return {
    actorId: entry.actorId,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId ?? null,
    sessionId: entry.sessionId ?? null,
    metadata: (entry.metadata ?? {}) as Prisma.InputJsonValue,
    ipAddress: entry.ipAddress ?? null,
    userAgent: entry.userAgent ?? null,
  };
}

/**
 * Write inside an existing transaction, so the audit trail and the change it
 * describes commit or roll back together.
 */
export async function recordAudit(
  tx: PrismaTransaction,
  entry: AuditEntry,
): Promise<void> {
  await tx.auditLog.create({ data: toData(entry) });
}

/**
 * Write outside a transaction, for things that are worth recording but must
 * not fail the request - a failed audit write should never block a sign-in.
 */
export async function recordAuditSafely(entry: AuditEntry): Promise<void> {
  try {
    await prisma.auditLog.create({ data: toData(entry) });
  } catch (error) {
    console.error('Failed to write audit log', error);
  }
}
