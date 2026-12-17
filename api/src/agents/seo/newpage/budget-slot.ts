import type { IStoreService } from '../../../core/sdk';
import { isNewPageChangeKind } from './quality-gate';

const APPROVALS_COLLECTION = 'approvals';
const CHANGES_COLLECTION = 'changes';

function draftIsNewPage(draft: unknown): boolean {
  if (!draft || typeof draft !== 'object') {
    return false;
  }
  const changeKind = String((draft as { changeKind?: string }).changeKind ?? '');
  return isNewPageChangeKind(changeKind);
}

/** True when a new-page slot is already used (pending draft or change this week). */
export function newPageWeeklySlotUsed(
  store: IStoreService,
  instanceId: string,
  now = new Date(),
): boolean {
  const pending = store.find(APPROVALS_COLLECTION, {
    filters: [
      { path: 'instanceId', op: 'eq', value: instanceId },
      { path: 'status', op: 'eq', value: 'pending' },
    ],
    limit: 50,
  });
  for (const row of pending) {
    if (draftIsNewPage(row.draft)) {
      return true;
    }
  }

  const weekStart = new Date(now);
  weekStart.setDate(now.getDate() - 7);
  const changes = store.find(CHANGES_COLLECTION, {
    filters: [{ path: 'instanceId', op: 'eq', value: instanceId }],
    limit: 200,
  });
  for (const change of changes) {
    if (!isNewPageChangeKind(String(change.changeKind ?? ''))) {
      continue;
    }
    const recordedAt = String(change.recordedAt ?? '');
    if (recordedAt && Date.parse(recordedAt) >= weekStart.getTime()) {
      return true;
    }
  }
  return false;
}

export function writeNewPageTaskEligibility(ctx: {
  store: IStoreService;
  instanceId: string;
  taskId: string;
}): boolean {
  if (!ctx.taskId.endsWith('.write-new-page')) {
    return true;
  }
  return !newPageWeeklySlotUsed(ctx.store, ctx.instanceId);
}