import { Injectable, Optional } from '@nestjs/common';
import { AgentsService } from '../agents/agents.service';
import { APPROVALS_COLLECTION, OWNER_DECISION_STATUSES } from '../approvals/approval.types';
import { CHANGES_COLLECTION, TERMINAL_CHANGE_STATES } from '../changes/change.types';
import type { InstanceLoopMeta } from '../loop/loop.types';
import { passIntervalMs } from '../loop/loop-settings';
import { StoreService } from '../store/store.service';
import { RUNS_COLLECTION } from '../tools/builtin-tools';
import type { RunRecord } from '../tools/tool.types';
import { WorkspacesService } from '../workspaces/workspaces.service';
import { toInstanceRecord } from './instance.mapper';
import { INSTANCES_COLLECTION, type InstanceRecord } from './instance.types';
import { OverviewStreamService } from './overview-stream.service';
import type {
  HomeOverviewResponse,
  InstanceOverviewCard,
  InstancePassSummary,
} from './overview.types';

export function computeNextPassAt(
  state: InstanceRecord['state'],
  loop: InstanceLoopMeta,
  nowMs: number,
): string | null {
  if (state.status !== 'idle') {
    return null;
  }
  const interval = passIntervalMs(loop);
  const lastEnded = loop.lastPassEndedAt
    ? Date.parse(loop.lastPassEndedAt)
    : 0;
  if (lastEnded <= 0) {
    return new Date(nowMs).toISOString();
  }
  return new Date(lastEnded + interval).toISOString();
}

@Injectable()
export class OverviewService {
  private nowMs: () => number = () => Date.now();

  constructor(
    private readonly store: StoreService,
    private readonly workspaces: WorkspacesService,
    private readonly agents: AgentsService,
    @Optional() private readonly overviewStream?: OverviewStreamService,
  ) {}

  /** @internal tests */
  setClockForTests(nowMs: () => number): void {
    this.nowMs = nowMs;
  }

  async buildOverview(): Promise<HomeOverviewResponse> {
    const workspaces = this.workspaces
      .list()
      .filter((ws) => ws.state !== 'archived')
      .map((ws) => ({
        id: ws.id,
        name: ws.name,
        state: ws.state,
        instances: [] as InstanceOverviewCard[],
      }));

    const byWorkspace = new Map(workspaces.map((ws) => [ws.id, ws]));

    for (const instance of this.listInstances()) {
      if (instance.state.status === 'archived') {
        continue;
      }
      const group = byWorkspace.get(instance.workspaceId);
      if (!group) {
        continue;
      }
      group.instances.push(await this.buildInstanceCard(instance));
    }

    return { workspaces };
  }

  async buildInstanceCard(instance: InstanceRecord): Promise<InstanceOverviewCard> {
    const doc = this.store.get(INSTANCES_COLLECTION, instance.id);
    const loop = (doc?.loop as InstanceLoopMeta | undefined) ?? {};
    const lastPass = this.readLastPass(instance.id);
    const headlineProvider = this.agents.getHeadlineProvider(instance.kindId);
    let headline: InstanceOverviewCard['headline'] = null;
    if (headlineProvider) {
      headline = await headlineProvider.headline({
        store: this.store,
        workspaceId: instance.workspaceId,
        instanceId: instance.id,
      });
    }

    return {
      id: instance.id,
      workspaceId: instance.workspaceId,
      kindId: instance.kindId,
      state: instance.state,
      lastPassEndedAt: loop.lastPassEndedAt,
      nextPassAt: computeNextPassAt(instance.state, loop, this.nowMs()),
      lastPass,
      pendingApprovals: this.countPendingApprovals(instance.id),
      openChanges: this.countOpenChanges(instance.id),
      headline,
    };
  }

  private listInstances(): InstanceRecord[] {
    return this.store
      .find(INSTANCES_COLLECTION, {
        sort: [{ path: 'createdAt', direction: 'asc' }],
      })
      .map(toInstanceRecord);
  }

  async notifyInstanceChanged(instanceId: string): Promise<void> {
    const doc = this.store.get(INSTANCES_COLLECTION, instanceId);
    const instance = doc ? toInstanceRecord(doc) : null;
    if (!instance || instance.state.status === 'archived') {
      return;
    }
    const card = await this.buildInstanceCard(instance);
    this.overviewStream?.publishInstanceUpdated(card);
  }

  private readLastPass(instanceId: string): InstancePassSummary | undefined {
    const runs = this.store.find(RUNS_COLLECTION, {
      filters: [{ path: 'instanceId', op: 'eq', value: instanceId }],
      sort: [{ path: 'endedAt', direction: 'desc' }],
      limit: 1,
    });
    const doc = runs[0];
    if (!doc) {
      return undefined;
    }
    const run = doc as unknown as RunRecord;
    if (!run.endedAt && !run.outcome) {
      return undefined;
    }
    return {
      endedAt: run.endedAt,
      outcome: run.outcome,
      taskId: run.taskId,
      reason: run.reason,
    };
  }

  private countPendingApprovals(instanceId: string): number {
    return this.store.count(APPROVALS_COLLECTION, {
      filters: [
        { path: 'instanceId', op: 'eq', value: instanceId },
        { path: 'status', op: 'in', value: OWNER_DECISION_STATUSES },
      ],
    });
  }

  private countOpenChanges(instanceId: string): number {
    const rows = this.store.find(CHANGES_COLLECTION, {
      filters: [{ path: 'instanceId', op: 'eq', value: instanceId }],
    });
    return rows.filter((row) => {
      const state = String(row.state ?? '');
      return !TERMINAL_CHANGE_STATES.includes(
        state as (typeof TERMINAL_CHANGE_STATES)[number],
      );
    }).length;
  }
}