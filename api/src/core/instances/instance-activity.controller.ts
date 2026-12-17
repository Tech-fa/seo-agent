import {
  Controller,
  Get,
  NotFoundException,
  Param,
  Query,
} from '@nestjs/common';
import { CHANGES_COLLECTION } from '../changes/change.types';
import type { ChangeRecord } from '../changes/change.types';
import { StoreService } from '../store/store.service';
import { RUNS_COLLECTION } from '../tools/builtin-tools';
import type { RunRecord } from '../tools/tool.types';
import { InstancesService } from './instances.service';

function runToListItem(run: RunRecord) {
  const startedAt = run.startedAt ?? run.createdAt;
  const endedAt = run.endedAt;
  let durationMs: number | null = null;
  if (startedAt && endedAt) {
    durationMs = Date.parse(endedAt) - Date.parse(startedAt);
  }
  return {
    id: run.id,
    outcome: run.outcome,
    taskId: run.taskId,
    reason: run.reason,
    startedAt,
    endedAt,
    durationMs,
    failureReason: run.failureReason,
    summary: run.summary,
  };
}

function runToDetail(run: RunRecord) {
  const prompts = [run.choicePrompt, run.taskPrompt].filter(
    (value): value is string => Boolean(value),
  );
  return {
    ...runToListItem(run),
    toolCalls: run.toolCalls ?? [],
    commits: run.commits ?? [],
    changes: run.changes ?? [],
    prompts,
    prompt: prompts.join('\n\n---\n\n'),
  };
}

@Controller('instances')
export class InstanceActivityController {
  constructor(
    private readonly instances: InstancesService,
    private readonly store: StoreService,
  ) {}

  @Get(':id/runs')
  listRuns(@Param('id') id: string, @Query('limit') limitRaw?: string) {
    this.requireInstance(id);
    const limit = Math.min(Number(limitRaw) || 50, 100);
    const docs = this.store.find(RUNS_COLLECTION, {
      filters: [{ path: 'instanceId', op: 'eq', value: id }],
      sort: [{ path: 'startedAt', direction: 'desc' }],
      limit,
    });
    return {
      runs: docs.map((doc) => runToListItem(doc as unknown as RunRecord)),
    };
  }

  @Get(':id/runs/:runId')
  getRun(@Param('id') id: string, @Param('runId') runId: string) {
    this.requireInstance(id);
    const doc = this.store.get(RUNS_COLLECTION, runId);
    if (!doc || String(doc.instanceId) !== id) {
      throw new NotFoundException({
        code: 'RUN_NOT_FOUND',
        message: 'Run not found',
      });
    }
    return { run: runToDetail(doc as unknown as RunRecord) };
  }

  @Get(':id/changes')
  listChanges(@Param('id') id: string, @Query('limit') limitRaw?: string) {
    this.requireInstance(id);
    const limit = Math.min(Number(limitRaw) || 50, 100);
    const docs = this.store.find(CHANGES_COLLECTION, {
      filters: [{ path: 'instanceId', op: 'eq', value: id }],
      sort: [{ path: 'recordedAt', direction: 'desc' }],
      limit,
    });
    return {
      changes: docs.map((doc) => {
        const change = doc as unknown as ChangeRecord;
        return {
          id: change.id,
          changeKind: change.changeKind,
          state: change.state,
          verdict: change.verdict,
          evidence: change.evidence,
          message: change.message,
          recordedAt: change.recordedAt,
        };
      }),
    };
  }

  private requireInstance(id: string) {
    const instance = this.instances.get(id);
    if (!instance) {
      throw new NotFoundException({
        code: 'INSTANCE_NOT_FOUND',
        message: 'Instance not found',
      });
    }
    return instance;
  }
}