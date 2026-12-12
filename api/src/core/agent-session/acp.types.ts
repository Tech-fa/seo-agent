export const ACP_PROTOCOL_VERSION = 1;

export type JsonRpcId = number | string;

export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id: JsonRpcId;
  method: string;
  params?: unknown;
}

export interface JsonRpcNotification {
  jsonrpc: '2.0';
  method: string;
  params?: unknown;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: JsonRpcId;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

export type JsonRpcMessage =
  | JsonRpcRequest
  | JsonRpcNotification
  | JsonRpcResponse;

export interface AcpMcpServerConfig {
  name: string;
  command: string;
  args?: string[];
  env?: Record<string, string>;
}

export interface AcpInitializeResult {
  protocolVersion: number;
  agentCapabilities?: Record<string, unknown>;
}

export interface AcpSessionNewParams {
  cwd: string;
  mcpServers: AcpMcpServerConfig[];
}

export interface AcpSessionNewResult {
  sessionId: string;
}

export interface AcpPromptContent {
  type: string;
  text?: string;
}

export interface AcpSessionPromptParams {
  sessionId: string;
  prompt: AcpPromptContent[];
}

export interface AcpSessionPromptResult {
  stopReason: string;
}

export interface AcpSessionUpdateParams {
  sessionId: string;
  update: Record<string, unknown>;
}

export interface AcpPermissionOption {
  optionId: string;
  name: string;
  kind: string;
}

export interface AcpToolCall {
  toolCallId: string;
  title: string;
  kind: string;
  status?: string;
  content?: unknown;
  locations?: Array<{ path?: string; line?: number }>;
}

export interface AcpSessionRequestPermissionParams {
  sessionId: string;
  toolCall: AcpToolCall;
  options: AcpPermissionOption[];
}

export interface AcpPermissionResult {
  outcome: 'allow' | 'deny';
  selectedOptionId: string;
}

export type SessionUpdate = Record<string, unknown>;