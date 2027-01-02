import type { IStoreService, StoreDocument } from '../../../core/sdk';
import { errorText } from './google-errors';
import { SEO_PULL_STATE_COLLECTION } from './types';

export type AgentJob = 'search-console-pull' | 'index-followups' | 'changed-page-inspections';

function errorId(instanceId: string, job: AgentJob): string {
  return `${instanceId}:${job}`;
}

/** What went wrong for the agent in the last run of the job, or null. */
export function getJobError(store: IStoreService, instanceId: string, job: AgentJob): string | null {
  const error = store.get(SEO_PULL_STATE_COLLECTION, errorId(instanceId, job))?.error;
  return typeof error === 'string' ? error : null;
}

/**
 * Runs a job for every SEO agent that is not archived. An error is stored for its
 * agent and does not stop the others; the first one is thrown at the end.
 */
export async function runForEachAgent(
  store: IStoreService,
  job: AgentJob,
  run: (agent: StoreDocument) => Promise<void>,
): Promise<void> {
  const agents = store.find('instances', {
    filters: [
      { path: 'kindId', op: 'eq', value: 'seo' },
      { path: 'state.status', op: 'neq', value: 'archived' },
    ],
  });
  const failures: unknown[] = [];
  for (const agent of agents) {
    const id = errorId(agent.id, job);
    try {
      await run(agent);
      store.delete(SEO_PULL_STATE_COLLECTION, id);
    } catch (cause) {
      failures.push(cause);
      store.put(SEO_PULL_STATE_COLLECTION, {
        id,
        workspaceId: String(agent.workspaceId ?? ''),
        instanceId: agent.id,
        error: errorText(cause),
        failedAt: new Date().toISOString(),
      });
    }
  }
  if (failures.length > 0) {
    throw failures[0];
  }
}
