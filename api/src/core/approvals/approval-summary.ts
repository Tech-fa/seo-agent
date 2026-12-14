import type { ApprovalRecord } from './approval.types';

export function summarizeApprovalFeedback(rows: ApprovalRecord[]): string {
  const notes = rows.filter(
    (row) =>
      row.status === 'rejected' &&
      typeof row.rejectionNote === 'string' &&
      row.rejectionNote.trim(),
  );
  const failures = rows.filter(
    (row) => row.status === 'failed' && row.executionDetail,
  );

  if (notes.length === 0 && failures.length === 0) {
    return 'No recent approval rejections or failures.';
  }

  const lines: string[] = [];
  for (const row of notes) {
    lines.push(
      `- Rejected ${row.actionType} (${row.id}): ${row.rejectionNote?.trim()}`,
    );
  }
  for (const row of failures) {
    const rule =
      row.failedGuardRuleId != null
        ? ` (rule ${row.failedGuardRuleId})`
        : '';
    lines.push(
      `- Failed ${row.actionType} (${row.id})${rule}: ${row.executionDetail}`,
    );
  }
  return lines.join('\n');
}