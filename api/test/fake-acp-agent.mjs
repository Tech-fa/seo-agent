#!/usr/bin/env node
/**
 * Scripted ACP server for unit tests. Set FAKE_ACP_SCRIPT to a JSON file path.
 *
 * Script shape:
 * {
 *   "prompts": [
 *     { "updates": [{ "sessionUpdate": "agent_message_chunk", "content": { "type": "text", "text": "hi" } }], "stopReason": "end_turn" },
 *     { "writeFiles": { ".git/config": "text" } },
 *     { "exitDuringPrompt": true }
 *   ]
 * }
 */
import fs from 'node:fs';
import readline from 'node:readline';

const scriptPath = process.env.FAKE_ACP_SCRIPT;
if (!scriptPath) {
  console.error('FAKE_ACP_SCRIPT is required');
  process.exit(2);
}

const script = JSON.parse(fs.readFileSync(scriptPath, 'utf8'));
const prompts = script.prompts ?? [];
let promptIndex = 0;
let sessionId = 'fake-session';
let sessionCwd = process.cwd();
let outboundId = 0;
/** @type {{ respond: () => void } | null} */
let heldPrompt = null;

const rl = readline.createInterface({ input: process.stdin });

function send(obj) {
  process.stdout.write(`${JSON.stringify(obj)}\n`);
}

function respond(id, result) {
  send({ jsonrpc: '2.0', id, result });
}

rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let msg;
  try {
    msg = JSON.parse(trimmed);
  } catch {
    return;
  }

  if (msg.method === 'initialize') {
    respond(msg.id, { protocolVersion: 1, agentCapabilities: {} });
    return;
  }

  if (msg.method === 'session/new') {
    sessionCwd = msg.params?.cwd ?? sessionCwd;
    sessionId = `fake-${promptIndex}-${Date.now()}`;
    const servers = msg.params?.mcpServers ?? [];
    if (script.expectMcpServerName) {
      const found = servers.some((s) => s.name === script.expectMcpServerName);
      if (!found) {
        console.error(
          `Expected MCP server ${script.expectMcpServerName}, got ${servers.map((s) => s.name).join(',')}`,
        );
        process.exit(3);
      }
    }
    respond(msg.id, { sessionId, modes: {}, models: {} });
    return;
  }

  if (msg.method === 'session/cancel') {
    respond(msg.id, {});
    if (heldPrompt) {
      heldPrompt.respond();
      heldPrompt = null;
    }
    return;
  }

  if (msg.method === 'session/prompt') {
    const scenario = prompts[promptIndex] ?? {
      updates: [],
      stopReason: 'end_turn',
    };
    promptIndex += 1;

    const finishPrompt = () => {
      if (scenario.exitDuringPrompt) {
        process.exit(0);
      }

      for (const [path, text] of Object.entries(scenario.writeFiles ?? {})) {
        fs.writeFileSync(path, text);
      }

      for (const update of scenario.updates ?? []) {
        send({
          jsonrpc: '2.0',
          method: 'session/update',
          params: { sessionId, update },
        });
      }

      if (scenario.requestPermission) {
        const permId = outboundId++;
        send({
          jsonrpc: '2.0',
          id: permId,
          method: 'session/request_permission',
          params: scenario.requestPermission,
        });
      }

      respond(msg.id, {
        stopReason: scenario.stopReason ?? 'end_turn',
      });
    };

    if (scenario.holdUntilCancel) {
      heldPrompt = { respond: finishPrompt };
      return;
    }

    finishPrompt();
    return;
  }

  if (msg.id !== undefined) {
    respond(msg.id, {});
  }
});

send({ jsonrpc: '2.0', method: 'ready', params: { cwd: sessionCwd } });