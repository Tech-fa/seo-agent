import type { InstanceRecord } from '../instances/instance.types';
import type { PackToolContext } from '../sdk/pack-types';
import type { IEventsService } from '../store/events.service.interface';
import type { IStoreService } from '../store/store.service.interface';
import type { StoreDocument } from '../store/store.types';

export type ToolTurnMode = 'pass' | 'chat' | 'idle';

export interface RunRecord {
  id: string;
  workspaceId: string;
  instanceId: string;
  taskId?: string;
  reason?: string;
  startedAt?: string;
  endedAt?: string;
  failureReason?: string;
  toolCalls?: ToolCallRecord[];
  outcome?: string;
  summary?: string;
  changes?: string[];
  commits?: string[];
  choicePrompt?: string;
  taskPrompt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ToolCallRecord {
  name: string;
  arguments: Record<string, unknown>;
  resultSummary: string;
  error?: string;
  recordedAt: string;
}

export interface RegisteredTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  readOnly: boolean;
  workspaceWide?: boolean;
  kindId?: string;
  shareable?: boolean;
  handler: (ctx: ToolContext, input: Record<string, unknown>) => Promise<unknown>;
}

export interface ToolContext {
  instance: InstanceRecord;
  workspaceId: string;
  run: RunRecord | null;
  store: IStoreService;
  events: IEventsService;
  packTool: PackToolContext;
}

export interface McpToolDescriptor {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export type WorkspaceDocument = StoreDocument & {
  realPath: string;
};