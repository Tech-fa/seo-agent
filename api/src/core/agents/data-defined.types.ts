import type {
  PackActionType,
  PackBudget,
  PackManifest,
} from '../sdk/pack-types';
import type { TaskLimits } from '../tasks/task.types';

export const DATA_DEFINED_EXPORT_VERSION = 1;

export interface DataDefinedTaskDraft {
  slug: string;
  name: string;
  group?: string;
  instructions: string;
  doneLooksLike?: string;
  allowedTools: string[];
  limits?: TaskLimits;
  enabled?: boolean;
}

export interface DataDefinedKindRecord {
  id: string;
  kindId: string;
  source: 'data';
  enabled: boolean;
  version: string;
  problems: string[];
  name: string;
  description: string;
  rolePrompt: string;
  requires: PackManifest['requires'];
  budgets: PackBudget[];
  actionTypes: PackActionType[];
  settingsSchema?: Record<string, unknown>;
}

export interface DataDefinedKindWriteInput {
  id: string;
  name: string;
  description: string;
  rolePrompt: string;
  requires?: PackManifest['requires'];
  budgets?: PackBudget[];
  actionTypes?: PackActionType[];
  settingsSchema?: Record<string, unknown>;
  tasks: DataDefinedTaskDraft[];
  enabled?: boolean;
}

export interface DataDefinedExportBundle {
  formatVersion: number;
  id: string;
  name: string;
  description: string;
  rolePrompt: string;
  requires: PackManifest['requires'];
  budgets: PackBudget[];
  actionTypes: PackActionType[];
  settingsSchema?: Record<string, unknown>;
  tasks: DataDefinedTaskDraft[];
}

export interface DataDefinedImportInput {
  bundle: DataDefinedExportBundle;
  id?: string;
}