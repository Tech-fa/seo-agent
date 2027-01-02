import type { IAgentsService } from '../agents/agents.service.interface';
import {
  APPROVALS_COLLECTION,
  type ApprovalRecord,
} from '../approvals/approval.types';
import { PLATFORM_ACTION_TYPES } from '../approvals/platform-action-types';
import { CHANGES_COLLECTION, type ChangeRecord } from '../changes/change.types';
import { toInstanceRecord } from '../instances/instance.mapper';
import {
  INSTANCES_COLLECTION,
  type InstanceRecord,
} from '../instances/instance.types';
import { readPlatformLoopConfig } from '../loop/loop-settings';
import type { EventRecord, IEventsService } from '../store/events.service.interface';
import type {
  IStoreService,
  JsonPathFilter,
} from '../store/store.service.interface';
import { TASKS_COLLECTION } from '../tasks/task.types';
import { RUNS_COLLECTION } from '../tools/builtin-tools';
import type { RunRecord } from '../tools/tool.types';
import type { IWorkspacesService } from '../workspaces/workspaces.service.interface';

const MAX_LISTED = 10;
const MAX_NAME_LENGTH = 100;

export interface WeeklySummaryDeps {
  store: IStoreService;
  events: Pick<IEventsService, 'list'>;
  agents: Pick<
    IAgentsService,
    'getRegistered' | 'getActionTypes' | 'getWeeklySummaryProvider'
  >;
  workspaces: Pick<IWorkspacesService, 'list'>;
  onPackError: (kindId: string, error: Error) => void;
}

interface Activity {
  changes: ChangeRecord[];
  verdicts: ChangeRecord[];
  /** Ids of the changes undone in the period, whenever they were judged. */
  undone: Set<string>;
  stuckChanges: ChangeRecord[];
  approvals: ApprovalRecord[];
  failedRuns: RunRecord[];
  stuckRuns: RunRecord[];
}

/** Agents can also give a reason in their own words; that is not repeated. */
const WAIT_REASONS = new Map([
  ['login', ': it needs you to sign in'],
  ['second_factor', ': it needs a second sign-in step'],
  ['captcha', ': it needs a captcha solved'],
  ['reconnect', ': reconnect Google under Settings'],
  ['session_unstable', ': its agent session keeps failing'],
  ['no_property', ': it has no access to its Search Console property'],
]);

function day(date: Date | string): string {
  return new Date(date).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
  });
}

/** Stored names can come from an agent: keep each on one line and short. */
function shortName(value: string): string {
  const name = value.replace(/\s+/g, ' ').trim();
  return name.length > MAX_NAME_LENGTH
    ? `${name.slice(0, MAX_NAME_LENGTH)}…`
    : name;
}

function listed(items: string[]): string[] {
  const lines = items.slice(0, MAX_LISTED).map((item) => `  - ${item}`);
  if (items.length > MAX_LISTED) {
    lines.push(`  - and ${items.length - MAX_LISTED} more`);
  }
  return lines;
}

/** "2 x Publish a change", the most frequent first. */
function tally(names: string[]): string[] {
  const counts = new Map<string, number>();
  for (const name of names) {
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return [...counts]
    .sort((a, b) => b[1] - a[1])
    .map(([name, n]) => `${n} x ${name}`);
}

function byInstance<T>(
  docs: { instanceId?: string | null }[],
): (instanceId: string) => T[] {
  const groups = new Map<string, T[]>();
  for (const doc of docs) {
    const id = String(doc.instanceId);
    const group = groups.get(id) ?? [];
    group.push(doc as unknown as T);
    groups.set(id, group);
  }
  return (instanceId) => groups.get(instanceId) ?? [];
}

function collectActivity(
  { store, events }: WeeklySummaryDeps,
  from: Date,
  now: Date,
): (instanceId: string) => Activity {
  const within = (path: string, earlierMs = 0): JsonPathFilter[] => [
    { path, op: 'gte', value: new Date(from.getTime() - earlierMs).toISOString() },
    { path, op: 'lt', value: new Date(now.getTime() - earlierMs).toISOString() },
  ];
  // A pass has two prompts, and each may take the full time.
  const longestPassMs =
    2 * readPlatformLoopConfig(store).passTimeoutMinutes * 60_000;

  const changes = byInstance<ChangeRecord>(
    store
      .find(CHANGES_COLLECTION, {
        filters: within('recordedAt'),
        sort: [{ path: 'recordedAt' }],
      })
      .filter((change) => change.pushed),
  );
  const verdicts = byInstance<ChangeRecord>(
    store.find(CHANGES_COLLECTION, { filters: within('verdictAt') }),
  );
  const undoings = byInstance<EventRecord>(
    events
      .list({ type: 'git.reverted', since: from.toISOString() })
      .filter((event) => event.recordedAt < now.toISOString()),
  );
  const stuckChanges = byInstance<ChangeRecord>(
    // Nothing writes to a stuck change again, so this is when it got stuck.
    store
      .find(CHANGES_COLLECTION, {
        filters: [{ path: 'state', op: 'eq', value: 'stuck' }],
      })
      .filter(
        ({ updatedAt }) =>
          updatedAt >= from.toISOString() && updatedAt < now.toISOString(),
      ),
  );
  const approvals = byInstance<ApprovalRecord>(
    store.find(APPROVALS_COLLECTION, {
      filters: [
        { path: 'status', op: 'eq', value: 'pending' },
        { path: 'expiresAt', op: 'gt', value: now.toISOString() },
      ],
      sort: [{ path: 'expiresAt' }],
    }),
  );
  const failedRuns = byInstance<RunRecord>(
    store
      .find(RUNS_COLLECTION, {
        filters: [{ path: 'outcome', op: 'eq', value: 'failed' }, ...within('endedAt')],
      })
      // The last email already reported an older one as never finished.
      .filter(
        ({ startedAt }) =>
          !startedAt || Date.parse(String(startedAt)) >= from.getTime() - longestPassMs,
      ),
  );
  const stuckRuns = byInstance<RunRecord>(
    store
      .find(RUNS_COLLECTION, { filters: within('startedAt', longestPassMs) })
      .filter((run) => !run.endedAt),
  );
  return (id) => ({
    changes: changes(id),
    verdicts: verdicts(id),
    undone: new Set(undoings(id).map((event) => String(event.data.changeId))),
    stuckChanges: stuckChanges(id),
    approvals: approvals(id),
    failedRuns: failedRuns(id),
    stuckRuns: stuckRuns(id),
  });
}

function changeLines(changes: ChangeRecord[]): string[] {
  if (changes.length === 0) {
    return [];
  }
  const items = changes.map((change) => {
    const [first = 'no page or file recorded', ...rest] =
      change.targets.length > 0 ? change.targets : change.files;
    const more = rest.length > 0 ? ` and ${rest.length} more` : '';
    return `${day(change.recordedAt)}: ${shortName(first)}${more} (${shortName(change.changeKind)})`;
  });
  return [`Changes made: ${changes.length}`, ...listed(items)];
}

function verdictLines({ verdicts, undone }: Activity): string[] {
  if (verdicts.length === 0 && undone.size === 0) {
    return [];
  }
  const kept = verdicts.filter((c) => c.verdict === 'keep').length;
  const inconclusive = verdicts.filter((c) => c.verdict === 'inconclusive').length;
  const toUndo = verdicts.filter((c) => c.verdict === 'revert' && !undone.has(c.id));
  const lines = [
    `Verdicts: ${kept} kept, ${undone.size} reverted, ${inconclusive} inconclusive`,
  ];
  if (toUndo.length > 0) {
    lines.push(`Judged worse than before but not undone yet: ${toUndo.length}`);
  }
  return lines;
}

function approvalLines(
  approvals: ApprovalRecord[],
  labelOf: (actionType: string) => string,
): string[] {
  if (approvals.length === 0) {
    return [];
  }
  return [
    `Waiting for your approval: ${approvals.length} (the first expires on ${day(approvals[0].expiresAt)})`,
    ...listed(tally(approvals.map((a) => labelOf(a.actionType)))),
  ];
}

function runLines(activity: Activity, tasks: Map<string, string>): string[] {
  const taskOf = ({ taskId }: RunRecord) =>
    taskId ? shortName(tasks.get(taskId) ?? taskId) : 'choosing a task';
  const lines: string[] = [];
  if (activity.failedRuns.length > 0) {
    const names = activity.failedRuns.map((run) =>
      run.failureReason
        ? `${taskOf(run)} (${shortName(run.failureReason).replace(/_/g, ' ')})`
        : taskOf(run),
    );
    lines.push(`Failed runs: ${activity.failedRuns.length}`, ...listed(tally(names)));
  }
  if (activity.stuckRuns.length > 0) {
    lines.push(
      `Runs that started but never finished: ${activity.stuckRuns.length}`,
      ...listed(tally(activity.stuckRuns.map(taskOf))),
    );
  }
  if (activity.stuckChanges.length > 0) {
    lines.push(
      `Changes that did not appear on the live site in time: ${activity.stuckChanges.length}`,
    );
  }
  return lines;
}

function activityLines(
  deps: WeeklySummaryDeps,
  instance: InstanceRecord,
  activity: Activity,
  tasks: Map<string, string>,
): string[] {
  const labels = new Map([
    ...PLATFORM_ACTION_TYPES.map((a) => [a.id, a.label] as const),
    ...deps.agents
      .getActionTypes(instance.kindId)
      .map((a) => [a.namespacedId, a.label] as const),
  ]);
  const waiting =
    instance.state.status === 'waiting'
      ? [`Stopped until you help${WAIT_REASONS.get(instance.state.reason) ?? ''}`]
      : [];
  return [
    ...waiting,
    ...changeLines(activity.changes),
    ...verdictLines(activity),
    ...approvalLines(activity.approvals, (type) => labels.get(type) ?? type),
    ...runLines(activity, tasks),
  ];
}

async function packLines(
  deps: WeeklySummaryDeps,
  instance: InstanceRecord,
): Promise<string[]> {
  const provider = deps.agents.getWeeklySummaryProvider(instance.kindId);
  if (!provider) {
    return [];
  }
  try {
    const lines = await provider.lines({
      store: deps.store,
      workspaceId: instance.workspaceId,
      instanceId: instance.id,
    });
    return lines.length > 0
      ? [`${provider.title}:`, ...lines.map((line) => `  ${line}`)]
      : [];
  } catch (error) {
    deps.onPackError(instance.kindId, error as Error);
    return [`${provider.title}: could not be read this time.`];
  }
}

/** Uses stored facts only: no messages, reasons or summaries that an agent wrote. */
export async function buildWeeklySummary(
  deps: WeeklySummaryDeps,
  from: Date,
  now: Date,
): Promise<{ subject: string; body: string }> {
  const { store } = deps;
  const activityOf = collectActivity(deps, from, now);
  const tasks = new Map(
    store.find(TASKS_COLLECTION).map((task) => [task.id, String(task.name)]),
  );
  const instances = store
    .find(INSTANCES_COLLECTION, { sort: [{ path: 'createdAt' }] })
    .map(toInstanceRecord)
    .filter((instance) => instance.state.status !== 'archived');

  let quiet = true;
  const sections: string[] = [];
  for (const workspace of deps.workspaces.list()) {
    if (workspace.state === 'archived') {
      continue;
    }
    for (const instance of instances) {
      if (instance.workspaceId !== workspace.id) {
        continue;
      }
      const activity = activityLines(deps, instance, activityOf(instance.id), tasks);
      quiet &&= activity.length === 0;
      const agentName =
        deps.agents.getRegistered(instance.kindId)?.manifest.name ??
        instance.kindId;
      sections.push(
        [
          `== ${shortName(workspace.name)}: ${agentName} ==`,
          ...(activity.length > 0 ? activity : ['Nothing to report.']),
          ...(await packLines(deps, instance)),
        ].join('\n'),
      );
    }
  }

  const period = `${day(from)} to ${day(now)}`;
  return {
    subject: `[Agents] Weekly summary, ${period}`,
    body: [
      quiet
        ? `A quiet week (${period}): no changes, no verdicts, no failed runs and nothing waiting for you.`
        : `What your agents did from ${period}.`,
      ...sections,
    ].join('\n\n'),
  };
}
