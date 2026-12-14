import type { InstanceRecord } from '../instances/instance.types';
import type {
  QueryResultRow,
  ViewQuery,
  ViewRecord,
  ViewValidationError,
  ViewWriteInput,
} from './view.types';

/** Public contract for the `views` core module. */
export interface IViewsService {
  readonly moduleId: 'views';

  listForInstance(instance: InstanceRecord): ViewRecord[];
  get(viewId: string): ViewRecord | null;
  validateWrite(
    input: unknown,
    kindId: string,
  ):
    | { ok: true; value: ViewWriteInput }
    | { ok: false; errors: ViewValidationError[] };
  writeForInstance(instance: InstanceRecord, input: ViewWriteInput): ViewRecord;
  runQuery(instance: InstanceRecord, query: ViewQuery): QueryResultRow[];
}