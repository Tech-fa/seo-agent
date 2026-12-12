import { INSTANCES_COLLECTION } from '../instances/instance.types';
import type { IInstancesService } from '../instances/instances.service.interface';
import type { IStoreService } from '../store/store.service.interface';
import { RUNS_COLLECTION } from '../tools/builtin-tools';

export function recoverInterruptedPasses(
  store: IStoreService,
  instances: IInstancesService,
  nowMs = Date.now(),
): void {
  for (const instance of instances.list()) {
    if (instance.state.status !== 'running') {
      continue;
    }
    const runs = store.find(RUNS_COLLECTION, {
      instanceId: instance.id,
      sort: [{ path: 'startedAt', direction: 'desc' }],
      limit: 1,
    });
    const run = runs[0];
    if (run && !run.endedAt) {
      store.patch(RUNS_COLLECTION, run.id, {
        outcome: 'failed',
        failureReason: 'interrupted',
        endedAt: new Date(nowMs).toISOString(),
      });
    }
    instances.transitionState(instance.id, { status: 'idle' });
  }
}