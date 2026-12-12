import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { AgentPack } from './core/sdk/pack-types';

function agentsRoot(): string {
  return join(__dirname, 'agents');
}

function isPackDirName(name: string): boolean {
  return name !== '.' && name !== '..' && !name.startsWith('.');
}

/** Loads compiled pack modules from each kind folder under api/src/agents at runtime. */
export async function loadAgentPacksFromDisk(): Promise<AgentPack[]> {
  const root = agentsRoot();
  if (!existsSync(root)) {
    return [];
  }

  const packs: AgentPack[] = [];
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || !isPackDirName(entry.name)) {
      continue;
    }
    const indexJs = join(root, entry.name, 'index.js');
    if (!existsSync(indexJs)) {
      continue;
    }
    const mod = (await import(`./agents/${entry.name}/index.js`)) as {
      default?: AgentPack;
      pack?: AgentPack;
    };
    const pack = mod.default ?? mod.pack;
    if (pack) {
      packs.push(pack);
    }
  }
  return packs;
}