import Ajv from 'ajv';
import type { AgentPack } from '../sdk/pack-types';
import { SDK_VERSION } from '../sdk/sdk-version';
import {
  assertKindId,
  assertLocalName,
} from './namespacing';

const KIND_ID_PATTERN = '/^[a-z][a-z0-9-]{0,30}$/';

const ajv = new Ajv({ allErrors: true, strict: false });

export interface PackValidationResult {
  ok: true;
  pack: AgentPack;
}

export interface PackValidationFailure {
  ok: false;
  kindId: string | null;
  problems: string[];
}

export type ValidatePackResult = PackValidationResult | PackValidationFailure;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function compileSchema(
  schema: Record<string, unknown>,
  label: string,
  problems: string[],
): boolean {
  try {
    ajv.compile(schema);
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    problems.push(`${label}: invalid JSON Schema (${message})`);
    return false;
  }
}

function collectDuplicateNames(
  items: { name?: string; id?: string; slug?: string; key?: string }[],
  field: 'name' | 'id' | 'slug' | 'key',
  label: string,
  problems: string[],
): void {
  const seen = new Set<string>();
  for (const item of items) {
    const value = item[field];
    if (typeof value !== 'string') continue;
    if (seen.has(value)) {
      problems.push(`${label}: duplicate ${field} "${value}"`);
    }
    seen.add(value);
  }
}

export function validateAgentPack(raw: unknown): ValidatePackResult {
  const problems: string[] = [];

  if (!isObject(raw)) {
    return { ok: false, kindId: null, problems: ['Pack must be an object'] };
  }

  const sdkVersion = raw.sdkVersion;
  if (sdkVersion !== SDK_VERSION) {
    const declared =
      sdkVersion === undefined ? 'missing' : String(sdkVersion);
    problems.push(
      `Pack SDK version mismatch: pack declares ${declared}, platform is ${SDK_VERSION}`,
    );
  }

  const manifest = raw.manifest;
  if (!isObject(manifest)) {
    problems.push('manifest is required');
    return { ok: false, kindId: null, problems };
  }

  const kindId = manifest.id;
  if (typeof kindId !== 'string' || !assertKindId(kindId)) {
    problems.push(
      `manifest.id must match ${KIND_ID_PATTERN} (got ${JSON.stringify(kindId)})`,
    );
  }

  const kindIdStr = typeof kindId === 'string' ? kindId : null;

  for (const field of [
    'name',
    'version',
    'description',
    'rolePrompt',
  ] as const) {
    if (typeof manifest[field] !== 'string' || manifest[field].length === 0) {
      problems.push(`manifest.${field} must be a non-empty string`);
    }
  }

  if (manifest.blockedUrlPatterns !== undefined) {
    if (!Array.isArray(manifest.blockedUrlPatterns)) {
      problems.push('manifest.blockedUrlPatterns must be an array when present');
    } else {
      for (const [index, pattern] of manifest.blockedUrlPatterns.entries()) {
        if (typeof pattern !== 'string' || pattern.length === 0) {
          problems.push(
            `manifest.blockedUrlPatterns[${index}] must be a non-empty string`,
          );
        }
      }
    }
  }

  const requires = manifest.requires;
  if (requires !== undefined && !isObject(requires)) {
    problems.push('manifest.requires must be an object when present');
  }

  if (manifest.blockedUrlPatterns !== undefined) {
    if (!Array.isArray(manifest.blockedUrlPatterns)) {
      problems.push('manifest.blockedUrlPatterns must be an array');
    } else {
      for (const [index, pattern] of manifest.blockedUrlPatterns.entries()) {
        if (typeof pattern !== 'string' || pattern.length === 0) {
          problems.push(
            `manifest.blockedUrlPatterns[${index}] must be a non-empty string`,
          );
        }
      }
    }
  }

  if (isObject(requires) && requires.connections !== undefined) {
    if (!Array.isArray(requires.connections)) {
      problems.push('manifest.requires.connections must be an array');
    } else {
      for (const [index, conn] of requires.connections.entries()) {
        if (!isObject(conn)) {
          problems.push(`manifest.requires.connections[${index}] must be an object`);
          continue;
        }
        if (typeof conn.provider !== 'string' || conn.provider.length === 0) {
          problems.push(
            `manifest.requires.connections[${index}].provider must be a string`,
          );
        }
        if (!Array.isArray(conn.scopes)) {
          problems.push(
            `manifest.requires.connections[${index}].scopes must be an array`,
          );
        }
      }
    }
  }

  if (raw.settingsSchema !== undefined) {
    if (!isObject(raw.settingsSchema)) {
      problems.push('settingsSchema must be a JSON Schema object');
    } else {
      compileSchema(raw.settingsSchema, 'settingsSchema', problems);
    }
  }

  const tools = Array.isArray(raw.tools) ? raw.tools : [];
  if (raw.tools !== undefined && !Array.isArray(raw.tools)) {
    problems.push('tools must be an array');
  }

  collectDuplicateNames(tools, 'name', 'tools', problems);

  for (const [index, tool] of tools.entries()) {
    if (!isObject(tool)) {
      problems.push(`tools[${index}] must be an object`);
      continue;
    }
    if (typeof tool.name !== 'string' || !assertLocalName(tool.name)) {
      problems.push(`tools[${index}].name must be a valid local name`);
    }
    if (typeof tool.description !== 'string') {
      problems.push(`tools[${index}].description must be a string`);
    }
    if (tool.inputSchema === undefined) {
      problems.push(`tools[${index}].inputSchema is required`);
    } else if (!isObject(tool.inputSchema)) {
      problems.push(`tools[${index}].inputSchema must be a JSON Schema object`);
    } else {
      compileSchema(
        tool.inputSchema,
        `tools[${index}].inputSchema`,
        problems,
      );
    }
    if (typeof tool.handler !== 'function') {
      problems.push(`tools[${index}].handler must be a function`);
    }
  }

  const seedTasks = Array.isArray(raw.seedTasks) ? raw.seedTasks : [];
  if (raw.seedTasks !== undefined && !Array.isArray(raw.seedTasks)) {
    problems.push('seedTasks must be an array');
  }
  collectDuplicateNames(seedTasks, 'slug', 'seedTasks', problems);
  for (const [index, task] of seedTasks.entries()) {
    if (!isObject(task)) {
      problems.push(`seedTasks[${index}] must be an object`);
      continue;
    }
    if (typeof task.slug !== 'string' || !assertLocalName(task.slug)) {
      problems.push(`seedTasks[${index}].slug must be a valid local name`);
    }
    if (typeof task.name !== 'string') {
      problems.push(`seedTasks[${index}].name must be a string`);
    }
    if (typeof task.instructions !== 'string') {
      problems.push(`seedTasks[${index}].instructions must be a string`);
    }
    if (typeof task.seedVersion !== 'number') {
      problems.push(`seedTasks[${index}].seedVersion must be a number`);
    }
  }

  const sections: {
    key: keyof AgentPack;
    label: string;
    idField: 'id' | 'slug' | 'key' | 'name';
  }[] = [
    { key: 'summaryProviders', label: 'summaryProviders', idField: 'id' },
    { key: 'guardRules', label: 'guardRules', idField: 'id' },
    { key: 'actionTypes', label: 'actionTypes', idField: 'id' },
    { key: 'budgets', label: 'budgets', idField: 'key' },
    { key: 'evaluators', label: 'evaluators', idField: 'id' },
    { key: 'seedViews', label: 'seedViews', idField: 'slug' },
    { key: 'viewableCollections', label: 'viewableCollections', idField: 'name' },
    { key: 'jobs', label: 'jobs', idField: 'id' },
    { key: 'eligibilityRules', label: 'eligibilityRules', idField: 'id' },
  ];

  for (const { key, label, idField } of sections) {
    const value = raw[key as string];
    if (value === undefined) continue;
    if (!Array.isArray(value)) {
      problems.push(`${label} must be an array`);
      continue;
    }
    collectDuplicateNames(
      value as { id?: string; slug?: string; key?: string; name?: string }[],
      idField as 'name' | 'id' | 'slug' | 'key',
      label,
      problems,
    );
  }

  if (raw.discoveryTask !== undefined) {
    if (!isObject(raw.discoveryTask)) {
      problems.push('discoveryTask must be an object');
    } else if (
      typeof (raw.discoveryTask as Record<string, unknown>).taskSlug !==
      'string'
    ) {
      problems.push('discoveryTask.taskSlug must be a string');
    }
  }

  if (problems.length > 0) {
    return { ok: false, kindId: kindIdStr, problems };
  }

  return { ok: true, pack: raw as unknown as AgentPack };
}