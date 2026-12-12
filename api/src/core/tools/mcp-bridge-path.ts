import { existsSync } from 'node:fs';
import { join } from 'node:path';

/** Resolves the MCP stdio bridge script for agent session spawn config. */
export function resolveMcpBridgeEntrypoint(): string {
  const js = join(__dirname, 'mcp-bridge.js');
  if (existsSync(js)) {
    return js;
  }
  const ts = join(__dirname, 'mcp-bridge.ts');
  if (existsSync(ts)) {
    return ts;
  }
  return js;
}