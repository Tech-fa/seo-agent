#!/usr/bin/env node
/**
 * Export AC-2 evidence for WI-3031 from $APP_HOME/store.sqlite.
 * Usage: npm run wi-3031-report -w api [-- workspacePath]
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import Database from 'better-sqlite3';
import { resolveAppHome, storeDatabasePath } from '../src/config/app.config';

const DEFAULT_FOURES_PATH =
  '/Users/alifawaz/Documents/ali/umb_apps/foures/foures_landing';

type Row = { id: string; body: string };

function parseBody(row: Row): Record<string, unknown> {
  return JSON.parse(row.body) as Record<string, unknown>;
}

function ms(iso: string | undefined): number | null {
  if (!iso || typeof iso !== 'string') {
    return null;
  }
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : null;
}

function intervalsOverlap(
  aStart: number,
  aEnd: number,
  bStart: number,
  bEnd: number,
): boolean {
  return aStart < bEnd && bStart < aEnd;
}

function repoRoot(): string {
  return resolve(dirname(dirname(dirname(__filename))));
}

function main(): void {
  const appHome = resolveAppHome();
  const dbPath = storeDatabasePath(appHome);
  if (!existsSync(dbPath)) {
    console.error(`No store at ${dbPath}. Start the platform and add the Foures workspace first.`);
    process.exit(1);
  }

  const workspacePathArg = process.argv[2]?.trim();
  const fouresPath = workspacePathArg || process.env.WI_3031_WORKSPACE_PATH?.trim() || DEFAULT_FOURES_PATH;

  const db = new Database(dbPath, { readonly: true });
  const workspaces = db.prepare('SELECT id, body FROM workspaces').all() as Row[];
  const workspace = workspaces.find((row) => {
    const body = parseBody(row);
    const path = String(body.path ?? '');
    const realPath = String(body.realPath ?? path);
    return (
      path === fouresPath ||
      realPath === fouresPath ||
      path.includes('foures_landing') ||
      realPath.includes('foures_landing')
    );
  });

  if (!workspace) {
    console.error(
      `No workspace matching Foures path (${fouresPath}). Add it in the console, then re-run.`,
    );
    process.exit(1);
  }

  const wsBody = parseBody(workspace);
  const workspaceId = workspace.id;

  const instances = (db.prepare('SELECT id, body FROM instances').all() as Row[]).filter(
    (row) => parseBody(row).workspaceId === workspaceId,
  );

  const instanceKinds = new Map<string, string>();
  for (const inst of instances) {
    const body = parseBody(inst);
    instanceKinds.set(inst.id, String(body.kindId ?? 'unknown'));
  }

  const runs = (db.prepare('SELECT id, body FROM runs').all() as Row[]).filter((row) => {
    const body = parseBody(row);
    return body.workspaceId === workspaceId;
  });

  const byInstance: Record<
    string,
    { kindId: string; outcomes: Record<string, number>; total: number; nonFailedRate: number | null }
  > = {};

  for (const [instanceId, kindId] of instanceKinds) {
    const outcomes: Record<string, number> = {};
    let total = 0;
    let failed = 0;
    for (const row of runs) {
      const body = parseBody(row);
      if (body.instanceId !== instanceId) {
        continue;
      }
      const outcome = String(body.outcome ?? 'unknown');
      outcomes[outcome] = (outcomes[outcome] ?? 0) + 1;
      total += 1;
      if (outcome === 'failed') {
        failed += 1;
      }
    }
    byInstance[instanceId] = {
      kindId,
      outcomes,
      total,
      nonFailedRate: total > 0 ? (total - failed) / total : null,
    };
  }

  const timedRuns = runs
    .map((row) => {
      const body = parseBody(row);
      const start = ms(String(body.startedAt ?? ''));
      const end = ms(String(body.endedAt ?? ''));
      if (start === null || end === null || end <= start) {
        return null;
      }
      return {
        runId: row.id,
        instanceId: String(body.instanceId ?? ''),
        start,
        end,
      };
    })
    .filter((row): row is NonNullable<typeof row> => row !== null)
    .sort((a, b) => a.start - b.start);

  const writePassOverlaps: Array<{
    runA: string;
    runB: string;
    instanceA: string;
    instanceB: string;
  }> = [];
  for (let i = 0; i < timedRuns.length; i += 1) {
    for (let j = i + 1; j < timedRuns.length; j += 1) {
      const a = timedRuns[i];
      const b = timedRuns[j];
      if (b.start >= a.end) {
        break;
      }
      if (intervalsOverlap(a.start, a.end, b.start, b.end)) {
        writePassOverlaps.push({
          runA: a.runId,
          runB: b.runId,
          instanceA: a.instanceId,
          instanceB: b.instanceId,
        });
      }
    }
  }

  const taskSeen = {
    crawl: false,
    indexPass: false,
    onPageInObservation: false,
    newPageDraft: false,
    outreachDraft: false,
  };

  for (const row of runs) {
    const body = parseBody(row);
    const taskId = String(body.taskId ?? '');
    if (taskId.includes('crawl-site') || taskId.includes('crawl')) {
      taskSeen.crawl = true;
    }
    if (
      taskId.includes('request-confirm-indexing') ||
      taskId.includes('compare-sitemap-index') ||
      taskId.includes('submit-stale-sitemap')
    ) {
      taskSeen.indexPass = true;
    }
  }

  const changes = (db.prepare('SELECT id, body FROM changes').all() as Row[]).filter((row) => {
    const body = parseBody(row);
    return body.workspaceId === workspaceId;
  });

  for (const row of changes) {
    const body = parseBody(row);
    const state = String(body.state ?? '');
    const kind = String(body.changeKind ?? body.kind ?? '');
    if (state === 'observing' && (kind === 'page' || kind.includes('page'))) {
      taskSeen.onPageInObservation = true;
    }
  }

  let approvals: Row[] = [];
  try {
    approvals = db.prepare('SELECT id, body FROM approvals').all() as Row[];
  } catch {
    approvals = [];
  }

  for (const row of approvals) {
    const body = parseBody(row);
    if (body.workspaceId !== workspaceId && body.instanceId) {
      const instWs = instances.find((i) => i.id === body.instanceId);
      if (!instWs) {
        continue;
      }
    }
    const actionType = String(body.actionType ?? '');
    const status = String(body.status ?? '');
    if (status === 'pending' || status === 'approved') {
      if (actionType === 'newPage' || actionType.includes('newPage')) {
        taskSeen.newPageDraft = true;
      }
      if (actionType === 'outreach' || actionType.includes('outreach')) {
        taskSeen.outreachDraft = true;
      }
    }
  }

  const loopDays =
    timedRuns.length === 0
      ? 0
      : (timedRuns[timedRuns.length - 1].end - timedRuns[0].start) / (24 * 60 * 60 * 1000);

  const report = {
    ticket: 'WI-3031',
    generatedAt: new Date().toISOString(),
    appHome,
    workspace: {
      id: workspaceId,
      path: wsBody.path,
      realPath: wsBody.realPath,
      publishBranch: wsBody.publishBranch,
      name: wsBody.name,
    },
    loopSpanDays: Math.round(loopDays * 100) / 100,
    instances: byInstance,
    writePassOverlapCount: writePassOverlaps.length,
    writePassOverlaps,
    seoTaskEvidence: taskSeen,
    changeCount: changes.length,
    draftApprovals: approvals
      .map((row) => {
        const body = parseBody(row);
        return {
          id: row.id,
          actionType: body.actionType,
          status: body.status,
          instanceId: body.instanceId,
        };
      })
      .filter((row) => row.actionType),
    notes:
      'Re-run after ≥3 days of loop activity (D1). nonFailedRate should be ≥0.9 per instance; overlap count 0; each seoTaskEvidence flag true.',
  };

  const outPath = join(repoRoot(), 'reports', 'WI-3031.json');
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  console.log(`Wrote ${outPath}`);
  db.close();
}

main();