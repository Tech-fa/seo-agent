/**
 * MCP stdio bridge: forwards tools/list and tools/call to the platform API (127.0.0.1).
 * Spawned by `agent acp` with AGENT_PLATFORM_API_BASE and AGENT_PLATFORM_TOOL_TOKEN in env.
 */
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';

const apiBase = process.env.AGENT_PLATFORM_API_BASE?.replace(/\/$/, '');
const token = process.env.AGENT_PLATFORM_TOOL_TOKEN?.trim();

if (!apiBase || !token) {
  console.error('AGENT_PLATFORM_API_BASE and AGENT_PLATFORM_TOOL_TOKEN are required');
  process.exit(2);
}

if (!/^http:\/\/127\.0\.0\.1(?::\d+)?\//.test(`${apiBase}/`)) {
  console.error('AGENT_PLATFORM_API_BASE must be http://127.0.0.1');
  process.exit(2);
}

async function apiPost<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(`${apiBase}${path}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`API ${response.status}: ${text}`);
  }
  return (await response.json()) as T;
}

async function main(): Promise<void> {
  const server = new Server(
    { name: 'agent-platform-bridge', version: '1.0.0' },
    { capabilities: { tools: {} } },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => {
    const result = await apiPost<{ tools: unknown[] }>('/tools/mcp/list');
    return { tools: result.tools };
  });

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const result = await apiPost<{
      content: Array<{ type: string; text: string }>;
      isError?: boolean;
    }>('/tools/mcp/call', {
      name: request.params.name,
      arguments: request.params.arguments ?? {},
    });
    return {
      content: result.content,
      isError: result.isError,
    };
  });

  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});