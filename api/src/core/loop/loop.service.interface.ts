import type { InstanceRecord } from '../instances/instance.types';

/** Public contract for the `loop` core module. */
export interface ILoopService {
  readonly moduleId: 'loop';

  onInstanceCreated(instance: InstanceRecord): void;
}
