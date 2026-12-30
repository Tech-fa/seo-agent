import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import type {
  AcpInitializeResult,
  AcpMcpServerConfig,
  AcpPermissionResult,
  AcpSessionNewResult,
  AcpSessionPromptResult,
  AcpSessionRequestPermissionParams,
  AcpSessionUpdateParams,
  JsonRpcId,
  JsonRpcMessage,
  JsonRpcNotification,
  JsonRpcRequest,
  JsonRpcResponse,
  SessionUpdate,
} from './acp.types';
import { ACP_PROTOCOL_VERSION } from './acp.types';

export interface AcpClientSpawnOptions {
  command: string;
  args: string[];
  cwd: string;
  env?: NodeJS.ProcessEnv;
}

export interface AcpClientHooks {
  onUpdate?: (update: SessionUpdate) => void;
  onPermission?: (
    params: AcpSessionRequestPermissionParams,
  ) => AcpPermissionResult;
}

export type AcpClientState = 'closed' | 'ready';

export class AcpClient {
  private child: ChildProcessWithoutNullStreams | null = null;
  private nextId = 0;
  private buffer = '';
  private pending = new Map<
    JsonRpcId,
    { resolve: (v: unknown) => void; reject: (e: Error) => void }
  >();
  private sessionId: string | null = null;
  private hooks: AcpClientHooks = {};
  state: AcpClientState = 'closed';
  readonly spawnedCwd: string;

  constructor(private readonly spawnOptions: AcpClientSpawnOptions) {
    this.spawnedCwd = spawnOptions.cwd;
  }

  setHooks(hooks: AcpClientHooks): void {
    this.hooks = hooks;
  }

  getSessionId(): string | null {
    return this.sessionId;
  }

  async open(mcpServers: AcpMcpServerConfig[] = []): Promise<void> {
    if (this.child) {
      throw new Error('ACP client already open');
    }
    const child = spawn(this.spawnOptions.command, this.spawnOptions.args, {
      cwd: this.spawnOptions.cwd,
      env: this.spawnOptions.env,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.child = child;
    // Without these listeners a spawn failure (agent not installed, or a
    // workspace folder that no longer exists, both reported as ENOENT) or a
    // write to a dead child is an unhandled 'error' event and kills the API.
    child.on('error', (error: Error) => {
      this.rejectAllPending(
        new Error(
          `ACP process failed (${this.spawnOptions.command} in ${this.spawnOptions.cwd}): ${error.message}`,
        ),
      );
      if (this.child === child) {
        this.state = 'closed';
        this.child = null;
      }
    });
    child.stdin.on('error', (error: Error) => {
      this.rejectAllPending(new Error(`ACP stdin error: ${error.message}`));
    });
    child.stdout.on('data', (chunk: Buffer) => this.ingest(chunk.toString()));
    child.stderr.on('data', () => {
      /* agent logs; platform ignores */
    });
    child.on('exit', () => {
      this.rejectAllPending(new Error('ACP process exited'));
      if (this.child === child) {
        this.state = 'closed';
        this.child = null;
      }
    });

    await this.request<AcpInitializeResult>('initialize', {
      protocolVersion: ACP_PROTOCOL_VERSION,
      clientInfo: { name: 'agent-platform', version: '0' },
    });

    const session = await this.request<AcpSessionNewResult>('session/new', {
      cwd: this.spawnedCwd,
      mcpServers,
    });
    this.sessionId = session.sessionId;
    this.state = 'ready';
  }

  async prompt(text: string): Promise<AcpSessionPromptResult> {
    const sessionId = this.requireSessionId();
    return this.request<AcpSessionPromptResult>('session/prompt', {
      sessionId,
      prompt: [{ type: 'text', text }],
    });
  }

  async cancel(): Promise<void> {
    const sessionId = this.requireSessionId();
    await this.request('session/cancel', { sessionId });
  }

  close(): void {
    if (this.child) {
      this.child.kill();
      this.child = null;
    }
    this.state = 'closed';
    this.sessionId = null;
    this.rejectAllPending(new Error('ACP client closed'));
  }

  isProcessAlive(): boolean {
    return this.child !== null && this.child.exitCode === null;
  }

  private requireSessionId(): string {
    if (!this.sessionId) {
      throw new Error('ACP session not established');
    }
    return this.sessionId;
  }

  private rejectAllPending(error: Error): void {
    for (const entry of this.pending.values()) {
      entry.reject(error);
    }
    this.pending.clear();
  }

  private ingest(chunk: string): void {
    this.buffer += chunk;
    let newline: number;
    while ((newline = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, newline).trim();
      this.buffer = this.buffer.slice(newline + 1);
      if (!line) {
        continue;
      }
      const message = JSON.parse(line) as JsonRpcMessage;
      this.dispatch(message);
    }
  }

  private dispatch(message: JsonRpcMessage): void {
    if ('id' in message && message.id !== undefined && 'method' in message) {
      void this.handleServerRequest(message as JsonRpcRequest);
      return;
    }
    if ('method' in message && !('id' in message)) {
      this.handleNotification(message as JsonRpcNotification);
      return;
    }
    if ('id' in message && !('method' in message)) {
      this.handleResponse(message as JsonRpcResponse);
    }
  }

  private handleNotification(notification: JsonRpcNotification): void {
    if (notification.method === 'session/update') {
      const params = notification.params as AcpSessionUpdateParams;
      this.hooks.onUpdate?.(params.update);
    }
  }

  private async handleServerRequest(request: JsonRpcRequest): Promise<void> {
    if (request.method === 'session/request_permission') {
      const params = request.params as AcpSessionRequestPermissionParams;
      const decision =
        this.hooks.onPermission?.(params) ??
        ({
          outcome: 'deny',
          selectedOptionId: 'reject-once',
        } satisfies AcpPermissionResult);
      await this.respond(request.id, {
        selectedOptionId: decision.selectedOptionId,
      });
      return;
    }
    await this.respond(request.id, {
      error: { code: -32601, message: `Unknown method: ${request.method}` },
    });
  }

  private handleResponse(response: JsonRpcResponse): void {
    const entry = this.pending.get(response.id);
    if (!entry) {
      return;
    }
    this.pending.delete(response.id);
    if (response.error) {
      entry.reject(new Error(response.error.message));
      return;
    }
    entry.resolve(response.result);
  }

  private respond(id: JsonRpcId, body: Record<string, unknown>): void {
    this.write({ jsonrpc: '2.0', id, ...body });
  }

  private write(payload: Record<string, unknown>): void {
    if (!this.child?.stdin.writable) {
      throw new Error('ACP stdin not writable');
    }
    this.child.stdin.write(`${JSON.stringify(payload)}\n`);
  }

  private request<T>(method: string, params?: unknown): Promise<T> {
    const id = ++this.nextId;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, {
        resolve: (v) => resolve(v as T),
        reject,
      });
      this.write({ jsonrpc: '2.0', id, method, params });
    });
  }
}