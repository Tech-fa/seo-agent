import type { RegisteredAgentPack } from '../agents/registered-pack';
import type { PackToolDefinition } from '../sdk/pack-types';
import type {
  McpToolDescriptor,
  RegisteredTool,
  ToolContext,
  ToolTurnMode,
} from './tool.types';

export class ToolNotAllowedError extends Error {
  readonly code = 'tool_not_allowed' as const;

  constructor(name: string) {
    super(`Tool not allowed: ${name}`);
    this.name = 'ToolNotAllowedError';
  }
}

export class ToolNotFoundError extends Error {
  readonly code = 'tool_not_found' as const;

  constructor(name: string) {
    super(`Tool not found: ${name}`);
    this.name = 'ToolNotFoundError';
  }
}

export interface ToolAccessContext {
  mode: ToolTurnMode;
  allowedNames?: ReadonlySet<string>;
  kindId: string;
}

export class ToolRegistry {
  private readonly tools = new Map<string, RegisteredTool>();

  registerPlatform(tool: RegisteredTool): void {
    this.tools.set(tool.name, { ...tool, readOnly: tool.readOnly ?? false });
  }

  clearPackTools(): void {
    for (const name of [...this.tools.keys()]) {
      if (this.tools.get(name)?.kindId) {
        this.tools.delete(name);
      }
    }
  }

  loadPackTools(pack: RegisteredAgentPack): void {
    for (const tool of pack.contributions.tools) {
      this.registerPackTool(pack.state.kindId, tool);
    }
  }

  registerPackTool(kindId: string, tool: PackToolDefinition): void {
    const namespaced = `${kindId}.${tool.name}`;
    this.tools.set(namespaced, {
      name: namespaced,
      description: tool.description,
      inputSchema: tool.inputSchema,
      readOnly: tool.readOnly ?? false,
      workspaceWide: tool.workspaceWide,
      kindId,
      shareable: tool.shareable ?? false,
      handler: async (ctx, input) => tool.handler(ctx.packTool, input),
    });
  }

  get(name: string): RegisteredTool | undefined {
    return this.tools.get(name);
  }

  listMcpTools(access: ToolAccessContext): McpToolDescriptor[] {
    const out: McpToolDescriptor[] = [];
    for (const tool of this.tools.values()) {
      if (tool.kindId && tool.kindId !== access.kindId && !tool.shareable) {
        continue;
      }
      if (!this.isAllowed(tool, access)) {
        continue;
      }
      out.push({
        name: tool.name,
        description: tool.description,
        inputSchema: tool.inputSchema,
      });
    }
    out.sort((a, b) => a.name.localeCompare(b.name));
    return out;
  }

  assertCallable(name: string, access: ToolAccessContext): RegisteredTool {
    const tool = this.tools.get(name);
    if (!tool) {
      throw new ToolNotFoundError(name);
    }
    if (tool.kindId && tool.kindId !== access.kindId && !tool.shareable) {
      throw new ToolNotAllowedError(name);
    }
    if (!this.isAllowed(tool, access)) {
      throw new ToolNotAllowedError(name);
    }
    return tool;
  }

  async call(
    name: string,
    input: Record<string, unknown>,
    ctx: ToolContext,
    access: ToolAccessContext,
  ): Promise<unknown> {
    const tool = this.assertCallable(name, access);
    if (tool.workspaceWide && !tool.readOnly) {
      throw new ToolNotAllowedError(name);
    }
    return tool.handler(ctx, input);
  }

  private isAllowed(tool: RegisteredTool, access: ToolAccessContext): boolean {
    if (access.mode === 'idle') {
      return false;
    }
    if (access.mode === 'chat') {
      return tool.readOnly;
    }
    const allowed = access.allowedNames;
    if (!allowed) {
      return false;
    }
    return allowed.has(tool.name);
  }
}