import Ajv from 'ajv';
import type { IAgentsService } from '../agents/agents.service.interface';
import type { InstanceRecord } from '../instances/instance.types';
import type { IInstancesService } from '../instances/instances.service.interface';
import type { IStoreService } from '../store/store.service.interface';
import type { IChangesService } from '../changes/changes.service.interface';
import type { IViewsService } from '../views/views.service.interface';
import { showUnmeasured, unmeasuredFields } from '../views/view.collections';
import type { PassContextStore } from './pass-context.store';
import type { RegisteredTool, RunRecord } from './tool.types';

const ajv = new Ajv({ allErrors: true, strict: false });

export const RUNS_COLLECTION = 'runs' as const;

export function createBuiltinTools(deps: {
  store: IStoreService;
  instances: IInstancesService;
  agents: IAgentsService;
  views: IViewsService;
  changes: IChangesService;
  passContext: PassContextStore;
}): RegisteredTool[] {
  return [
    {
      name: 'store.read',
      description:
        'Read documents from this instance pack collections. A figure of "not measured" is not a zero: nothing records it.',
      readOnly: true,
      inputSchema: {
        type: 'object',
        properties: {
          collection: { type: 'string' },
          id: { type: 'string' },
          limit: { type: 'number' },
        },
        required: ['collection'],
      },
      handler: async (ctx, input) => {
        const collection = String(input.collection);
        const unmeasured = unmeasuredFields(
          collection,
          ctx.instance.kindId,
          deps.agents,
          {
            store: ctx.store,
            workspaceId: ctx.instance.workspaceId,
            instanceId: ctx.instance.id,
          },
        );
        if (input.id) {
          const doc = ctx.store.get(collection, String(input.id));
          return { documents: showUnmeasured(doc ? [doc] : [], unmeasured) };
        }
        const limit =
          typeof input.limit === 'number' ? input.limit : undefined;
        const documents = ctx.store.find(collection, { limit });
        return { documents: showUnmeasured(documents, unmeasured) };
      },
    },
    {
      name: 'changes.list',
      description: 'List change records for this instance.',
      readOnly: true,
      inputSchema: {
        type: 'object',
        properties: {
          limit: { type: 'number' },
        },
      },
      handler: async (ctx, input) => {
        const limit =
          typeof input.limit === 'number' ? Math.min(input.limit, 100) : 50;
        const all = deps.changes.listChanges(ctx.instance.workspaceId);
        const mine = all
          .filter((c) => c.instanceId === ctx.instance.id)
          .slice(0, limit);
        return { changes: mine };
      },
    },
    {
      name: 'profile.read',
      description: 'Read the instance profile.',
      readOnly: true,
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      handler: async (ctx) => ({ profile: ctx.instance.profile }),
    },
    {
      name: 'profile.write',
      description: 'Update profile fields on this instance.',
      readOnly: false,
      inputSchema: {
        type: 'object',
        additionalProperties: true,
      },
      handler: async (ctx, input) => {
        const schema = deps.agents.getProfileSchema(ctx.instance.kindId);
        if (schema) {
          const validate = ajv.compile(schema);
          if (!validate(input)) {
            throw new Error('Profile patch failed validation');
          }
        }
        const updated = deps.instances.patchProfile(ctx.instance.id, {
          profile: input,
        });
        return { profile: updated.profile };
      },
    },
    {
      name: 'task.choose',
      description: 'Choose one eligible task for this pass.',
      readOnly: false,
      inputSchema: {
        type: 'object',
        properties: {
          taskId: { type: 'string' },
          reason: { type: 'string' },
        },
        required: ['taskId', 'reason'],
      },
      handler: async (ctx, input) => {
        const result = deps.passContext.handleChoose(ctx.instance.id, {
          taskId: input.taskId as string | undefined,
          reason: input.reason as string | undefined,
        });
        if (result.ok) {
          const runId = ctx.run?.id;
          if (runId) {
            deps.store.patch(RUNS_COLLECTION, runId, {
              taskId: input.taskId,
              reason: input.reason,
            });
          }
          return { ok: true };
        }
        throw new Error(result.message);
      },
    },
    {
      name: 'views.write',
      description:
        'Create or update an instance view (JSON widgets and declarative queries).',
      readOnly: false,
      inputSchema: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          title: { type: 'string' },
          description: { type: 'string' },
          widgets: { type: 'array' },
        },
        required: ['title', 'widgets'],
      },
      handler: async (ctx, input) => {
        const validated = deps.views.validateWrite(
          input,
          ctx.instance.kindId,
        );
        if (!validated.ok) {
          return { ok: false, errors: validated.errors };
        }
        const view = deps.views.writeForInstance(
          ctx.instance,
          validated.value,
        );
        return { ok: true, id: view.id, view };
      },
    },
    {
      name: 'run.report',
      description: 'Report pass outcome and summary.',
      readOnly: false,
      inputSchema: {
        type: 'object',
        properties: {
          outcome: { type: 'string' },
          summary: { type: 'string' },
          needsYou: { type: 'boolean' },
          waitingReason: { type: 'string' },
          waitingDetail: { type: 'string' },
        },
        required: ['outcome'],
      },
      handler: async (ctx, input) => {
        const runId = ctx.run?.id;
        if (!runId) {
          throw new Error('No active run for run.report');
        }
        const patch: Record<string, unknown> = {
          outcome: input.outcome,
        };
        if (input.summary !== undefined) {
          patch.summary = input.summary;
        }
        deps.store.patch(RUNS_COLLECTION, runId, patch);
        const outcome = String(input.outcome);
        const needsYou = Boolean(input.needsYou);
        if (outcome === 'waiting' || needsYou) {
          deps.instances.transitionState(ctx.instance.id, {
            status: 'waiting',
            reason: needsYou
              ? 'needsYou'
              : String(input.waitingReason ?? 'needsYou'),
            detail:
              typeof input.waitingDetail === 'string'
                ? input.waitingDetail
                : typeof input.summary === 'string'
                  ? input.summary
                  : undefined,
          });
        }
        return { ok: true, runId };
      },
    },
  ];
}

export function ensureRunDocument(
  store: IStoreService,
  params: {
    runId: string;
    workspaceId: string;
    instanceId: string;
  },
): RunRecord {
  const existing = store.get(RUNS_COLLECTION, params.runId) as RunRecord | null;
  if (existing) {
    return existing;
  }
  const now = new Date().toISOString();
  return store.put(RUNS_COLLECTION, {
    id: params.runId,
    workspaceId: params.workspaceId,
    instanceId: params.instanceId,
    toolCalls: [],
    createdAt: now,
    updatedAt: now,
  }) as RunRecord;
}

export function appendToolCall(
  store: IStoreService,
  runId: string,
  record: NonNullable<RunRecord['toolCalls']>[number],
): void {
  const run = store.get(RUNS_COLLECTION, runId) as RunRecord | null;
  if (!run) {
    return;
  }
  const toolCalls = [...(run.toolCalls ?? []), record];
  store.patch(RUNS_COLLECTION, runId, { toolCalls });
}