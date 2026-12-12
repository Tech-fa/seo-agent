import type { AcpMcpServerConfig } from '../agent-session/acp.types';
import type { McpToolDescriptor } from './tool.types';

export interface CallToolInput {
  name: string;
  arguments: Record<string, unknown>;
}

export interface CallToolResult {
  content: Array<{ type: 'text'; text: string }>;
  isError?: boolean;
}

/** Public contract for the `tools` core module. */
export interface IToolsService {
  readonly moduleId: 'tools';

  reloadPackTools(): void;

  mcpServerConfigForInstance(instanceId: string): AcpMcpServerConfig;

  rotateSessionToken(instanceId: string): string;

  beginPass(
    instanceId: string,
    runId: string,
    allowedToolNames: string[],
  ): void;

  beginChatTurn(instanceId: string, runId?: string | null): void;

  endTurn(instanceId: string): void;

  listToolsForToken(token: string): McpToolDescriptor[];

  callToolForToken(token: string, input: CallToolInput): Promise<CallToolResult>;

  validateToken(token: string): boolean;

  /** @internal tests read the session token without rotating */
  getSessionToken(instanceId: string): string;
}