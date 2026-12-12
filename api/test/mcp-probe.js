#!/usr/bin/env node
const { Client } = require('@modelcontextprotocol/sdk/client');
const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js');

const raw = process.env.MCP_PROBE_CONFIG;
if (!raw) {
  console.error('MCP_PROBE_CONFIG required');
  process.exit(2);
}

const config = JSON.parse(raw);

async function main() {
  const transport = new StdioClientTransport({
    command: config.command,
    args: config.args ?? [],
    env: { ...process.env, ...config.env },
  });
  const client = new Client({ name: 'mcp-probe', version: '0' });
  await client.connect(transport);

  const listed = await client.listTools();
  const toolNames = listed.tools.map((t) => t.name);
  const callResults = [];
  for (const call of config.calls ?? []) {
    const result = await client.callTool({
      name: call.name,
      arguments: call.arguments ?? {},
    });
    callResults.push({ name: call.name, result });
  }

  process.stdout.write(
    `${JSON.stringify({ toolNames, calls: callResults })}\n`,
  );
  await client.close();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});