import type { AgentsService } from '../agents/agents.service';
import { PLATFORM_TASK_TOOL_NAMES, type TaskRecord } from './task.types';

export function knownToolNamesForKind(
  agents: AgentsService,
  kindId: string,
): Set<string> {
  const state = agents.getPackState(kindId);
  if (state?.source === 'data') {
    return new Set(agents.listShareableTools().map((tool) => tool.name));
  }

  const names = new Set<string>(PLATFORM_TASK_TOOL_NAMES);
  const pack = agents.getRegistered(kindId);
  if (pack) {
    for (const tool of pack.contributions.tools) {
      names.add(tool.namespacedName);
    }
  }
  return names;
}

export function taskIsUnavailable(
  task: TaskRecord,
  knownTools: Set<string>,
): boolean {
  const tools = task.allowedTools ?? [];
  if (tools.length === 0) {
    return false;
  }
  return tools.some((name) => !knownTools.has(name));
}

export function listToolsForKindResponse(
  agents: AgentsService,
  kindId: string,
): { name: string; description: string; readOnly: boolean }[] {
  const state = agents.getPackState(kindId);
  if (state?.source === 'data') {
    return agents.listShareableTools().map((tool) => ({
      name: tool.name,
      description: tool.description,
      readOnly: tool.readOnly,
    }));
  }

  const out: { name: string; description: string; readOnly: boolean }[] =
    PLATFORM_TASK_TOOL_NAMES.map((name) => ({
      name,
      description: platformToolDescription(name),
      readOnly: name !== 'profile.write',
    }));

  const pack = agents.getRegistered(kindId);
  if (pack) {
    for (const tool of pack.contributions.tools) {
      out.push({
        name: tool.namespacedName,
        description: tool.description,
        readOnly: tool.readOnly ?? false,
      });
    }
  }
  return out;
}

function platformToolDescription(name: string): string {
  switch (name) {
    case 'store.read':
      return 'Read documents from pack collections.';
    case 'profile.read':
      return 'Read instance profile fields.';
    case 'profile.write':
      return 'Write instance profile fields.';
    default:
      return name;
  }
}