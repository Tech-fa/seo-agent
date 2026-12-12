import { randomBytes } from 'node:crypto';
import type { ToolTurnMode } from './tool.types';

export interface InstanceToolSessionState {
  token: string;
  mode: ToolTurnMode;
  runId: string | null;
  allowedNames: Set<string> | null;
}

export class InstanceToolSessionStore {
  private readonly byInstance = new Map<string, InstanceToolSessionState>();

  ensure(instanceId: string): InstanceToolSessionState {
    const existing = this.byInstance.get(instanceId);
    if (existing) {
      return existing;
    }
    const created: InstanceToolSessionState = {
      token: newToken(),
      mode: 'idle',
      runId: null,
      allowedNames: null,
    };
    this.byInstance.set(instanceId, created);
    return created;
  }

  rotateToken(instanceId: string): string {
    const state = this.ensure(instanceId);
    state.token = newToken();
    return state.token;
  }

  resolveToken(token: string): InstanceToolSessionState | null {
    for (const state of this.byInstance.values()) {
      if (state.token === token) {
        return state;
      }
    }
    return null;
  }

  instanceIdForToken(token: string): string | null {
    for (const [instanceId, state] of this.byInstance.entries()) {
      if (state.token === token) {
        return instanceId;
      }
    }
    return null;
  }

  get(instanceId: string): InstanceToolSessionState | undefined {
    return this.byInstance.get(instanceId);
  }

  beginPass(
    instanceId: string,
    runId: string,
    allowedToolNames: string[],
  ): InstanceToolSessionState {
    const state = this.ensure(instanceId);
    const allowed = new Set(allowedToolNames);
    allowed.add('run.report');
    state.mode = 'pass';
    state.runId = runId;
    state.allowedNames = allowed;
    return state;
  }

  beginChat(instanceId: string, runId: string | null = null): InstanceToolSessionState {
    const state = this.ensure(instanceId);
    state.mode = 'chat';
    state.runId = runId;
    state.allowedNames = null;
    return state;
  }

  endTurn(instanceId: string): void {
    const state = this.byInstance.get(instanceId);
    if (!state) {
      return;
    }
    state.mode = 'idle';
    state.runId = null;
    state.allowedNames = null;
  }
}

function newToken(): string {
  return randomBytes(32).toString('base64url');
}