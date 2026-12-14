import type { PackRegistry } from './pack-registry';

export const PLATFORM_SHAREABLE_TOOL_NAMES = [
  'store.read',
  'profile.read',
  'profile.write',
  'git.propose',
] as const;

export interface ShareableToolInfo {
  name: string;
  description: string;
  readOnly: boolean;
  ownerKindId?: string;
}

const PLATFORM_DESCRIPTIONS: Record<string, string> = {
  'store.read': 'Read documents from pack collections.',
  'profile.read': 'Read the instance profile.',
  'profile.write': 'Write instance profile fields.',
  'git.propose': 'Propose a guarded commit and push for workspace file changes.',
};

export function listAllShareableTools(
  registry: PackRegistry,
): ShareableToolInfo[] {
  const out: ShareableToolInfo[] = PLATFORM_SHAREABLE_TOOL_NAMES.map((name) => ({
    name,
    description: PLATFORM_DESCRIPTIONS[name] ?? name,
    readOnly: name !== 'profile.write' && name !== 'git.propose',
  }));

  for (const pack of registry.listEnabled()) {
    for (const tool of pack.contributions.tools) {
      if (tool.shareable) {
        out.push({
          name: tool.namespacedName,
          description: tool.description,
          readOnly: tool.readOnly ?? false,
          ownerKindId: pack.state.kindId,
        });
      }
    }
  }

  out.sort((a, b) => a.name.localeCompare(b.name));
  return out;
}

export function shareableToolNames(registry: PackRegistry): Set<string> {
  return new Set(listAllShareableTools(registry).map((t) => t.name));
}