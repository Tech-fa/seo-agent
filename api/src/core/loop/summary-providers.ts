import type { IAgentsService } from '../agents/agents.service.interface';
import type { IChangesService } from '../changes/changes.service.interface';
import type { InstanceRecord } from '../instances/instance.types';
import type { IInstancesService } from '../instances/instances.service.interface';
import type { IStoreService } from '../store/store.service.interface';
import { RUNS_COLLECTION } from '../tools/builtin-tools';
import type { SummaryProviderEntry } from './loop.types';

export interface SummaryProviderDeps {
  store: IStoreService;
  instances: IInstancesService;
  agents: IAgentsService;
  changes: IChangesService;
  peekQueuedMessages: (instanceId: string) => { text: string }[];
  listApprovedDrafts?: (instanceId: string) => Promise<{ summary: string }[]>;
}

export function buildSummaryProviders(
  instance: InstanceRecord,
  deps: SummaryProviderDeps,
): SummaryProviderEntry[] {
  const platform: SummaryProviderEntry[] = [
    {
      id: 'platform.messages',
      title: 'Queued messages',
      summarize: async () => {
        const items = deps.peekQueuedMessages(instance.id);
        if (items.length === 0) {
          return 'No queued messages.';
        }
        return items.map((m) => `- ${m.text}`).join('\n');
      },
    },
    {
      id: 'platform.approvals',
      title: 'Approvals',
      summarize: async () => {
        const drafts = deps.listApprovedDrafts
          ? await deps.listApprovedDrafts(instance.id)
          : [];
        if (drafts.length === 0) {
          return 'No approved drafts ready.';
        }
        return drafts.map((d) => `- ${d.summary}`).join('\n');
      },
    },
    {
      id: 'platform.changes',
      title: 'Open changes',
      summarize: async () => deps.changes.summarizeOpenChanges(instance.workspaceId),
    },
    {
      id: 'platform.neighbours',
      title: 'Neighbour agents',
      summarize: async () =>
        summarizeNeighbours(instance, deps.store, deps.instances),
    },
  ];

  const packProviders = deps.agents.getSummaryProviders(instance.kindId).map(
    (provider) => ({
      id: provider.namespacedId,
      title: provider.title,
      summarize: async () =>
        provider.summarize({
          store: deps.store,
          workspaceId: instance.workspaceId,
          instanceId: instance.id,
        }),
    }),
  );

  return [...platform, ...packProviders];
}

async function summarizeNeighbours(
  instance: InstanceRecord,
  store: IStoreService,
  instances: IInstancesService,
): Promise<string> {
  const neighbours = instances
    .list(instance.workspaceId)
    .filter((row) => row.id !== instance.id && row.state.status !== 'archived');

  if (neighbours.length === 0) {
    return 'No other agents on this workspace.';
  }

  const lines: string[] = [];
  for (const neighbour of neighbours) {
    const runs = store.find(RUNS_COLLECTION, {
      instanceId: neighbour.id,
      sort: [{ path: 'endedAt', direction: 'desc' }],
      limit: 5,
    });
    lines.push(`### ${neighbour.kindId} (${neighbour.id})`);
    if (runs.length === 0) {
      lines.push('Recent runs: none');
    } else {
      lines.push('Recent runs:');
      for (const run of runs) {
        const summary = String(run.summary ?? run.outcome ?? 'unknown');
        lines.push(
          `- ${run.taskId ?? 'task?'}: ${summary} (ended ${run.endedAt ?? '?'})`,
        );
      }
    }
    lines.push('Open changes: (see platform changes section)');
  }
  return lines.join('\n');
}