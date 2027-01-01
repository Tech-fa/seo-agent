import {
  forwardRef,
  Inject,
  Injectable,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { LISTEN_HOST, resolvePort } from '../../config/app.config';
import type { AcpMcpServerConfig } from '../agent-session/acp.types';
import { AgentsService } from '../agents/agents.service';
import { namespaceActionTypeId } from '../agents/namespacing';
import type { InstanceRecord } from '../instances/instance.types';
import { InstancesService } from '../instances/instances.service';
import type { PackToolServices } from '../sdk/pack-types';
import { EventsService } from '../store/events.service';
import { StoreService } from '../store/store.service';
import { ViewsService } from '../views/views.service';
import type { IViewsService } from '../views/views.service.interface';
import { WORKSPACES_COLLECTION } from '../workspaces/workspace.types';
import {
  appendToolCall,
  createBuiltinTools,
  ensureRunDocument,
} from './builtin-tools';
import { InstanceToolSessionStore } from './instance-tool-session';
import { PassContextStore } from './pass-context.store';
import { resolveMcpBridgeEntrypoint } from './mcp-bridge-path';
import { redactValue, summarizeToolResult } from './redactor';
import { buildToolContext } from './tool-context';
import { ConnectionsService } from '../connections/connections.service';
import type { IConnectionsService } from '../connections/connections.service.interface';
import { ApprovalsService } from '../approvals/approvals.service';
import type { IApprovalsService } from '../approvals/approvals.service.interface';
import { BrowserService } from '../browser/browser.service';
import { createMailTools } from '../mail/mail-tools';
import { MailService } from '../mail/mail.service';
import type { IMailService } from '../mail/mail.service.interface';
import { createBrowserTools } from '../browser/browser-tools';
import { ChangesService } from '../changes/changes.service';
import { GitService } from '../git/git.service';
import { createApprovalsTools } from '../approvals/approvals-tools';
import { createGitTools } from './git-tools';
import {
  ToolNotAllowedError,
  ToolNotFoundError,
  ToolRegistry,
  type ToolAccessContext,
} from './tool-registry';
import type {
  CallToolInput,
  CallToolResult,
  IToolsService,
} from './tools.service.interface';
import type { McpToolDescriptor } from './tool.types';

const MCP_SERVER_NAME = 'agent-platform';

@Injectable()
export class ToolsService implements IToolsService, OnModuleInit {
  readonly moduleId = 'tools' as const;

  private readonly registry = new ToolRegistry();
  private readonly sessions = new InstanceToolSessionStore();

  constructor(
    private readonly store: StoreService,
    private readonly events: EventsService,
    private readonly agents: AgentsService,
    @Inject(forwardRef(() => InstancesService))
    private readonly instances: InstancesService,
    @Inject(forwardRef(() => ViewsService))
    private readonly views: IViewsService,
    private readonly passContext: PassContextStore,
    private readonly changes: ChangesService,
    private readonly git: GitService,
    private readonly browser: BrowserService,
    @Inject(forwardRef(() => MailService))
    private readonly mail: IMailService,
    @Inject(forwardRef(() => ApprovalsService))
    private readonly approvals: IApprovalsService,
    @Optional()
    @Inject(forwardRef(() => ConnectionsService))
    private readonly connections?: IConnectionsService,
  ) {}

  onModuleInit(): void {
    for (const tool of createBuiltinTools({
      store: this.store,
      instances: this.instances,
      agents: this.agents,
      views: this.views,
      changes: this.changes,
      passContext: this.passContext,
    })) {
      this.registry.registerPlatform(tool);
    }
    for (const tool of createGitTools({
      git: this.git,
      passContext: this.passContext,
      approvals: this.approvals,
    })) {
      this.registry.registerPlatform(tool);
    }
    for (const tool of createApprovalsTools({
      approvals: this.approvals,
      passContext: this.passContext,
    })) {
      this.registry.registerPlatform(tool);
    }
    for (const tool of createBrowserTools({
      browser: this.browser,
      agents: this.agents,
      instances: this.instances,
    })) {
      this.registry.registerPlatform(tool);
    }
    for (const tool of createMailTools({
      mail: this.mail,
      approvals: this.approvals,
      passContext: this.passContext,
    })) {
      this.registry.registerPlatform(tool);
    }
    this.reloadPackTools();
  }

  reloadPackTools(): void {
    this.registry.clearPackTools();
    for (const pack of this.agents.listKinds()) {
      const registered = this.agents.getRegistered(pack.id);
      if (!registered || !pack.enabled) {
        continue;
      }
      this.registry.loadPackTools(registered);
    }
  }

  mcpServerConfigForInstance(instanceId: string): AcpMcpServerConfig {
    const token = this.sessions.ensure(instanceId).token;
    const entry = resolveMcpBridgeEntrypoint();
    const isTs = entry.endsWith('.ts');
    return {
      name: MCP_SERVER_NAME,
      command: process.execPath,
      args: isTs
        ? ['-r', 'ts-node/register/transpile-only', entry]
        : [entry],
      env: {
        AGENT_PLATFORM_API_BASE: `http://${LISTEN_HOST}:${resolvePort()}/api`,
        AGENT_PLATFORM_TOOL_TOKEN: token,
      },
    };
  }

  rotateSessionToken(instanceId: string): string {
    return this.sessions.rotateToken(instanceId);
  }

  beginPass(
    instanceId: string,
    runId: string,
    allowedToolNames: string[],
  ): void {
    const instance = this.instances.get(instanceId);
    if (!instance) {
      throw new Error(`Instance not found: ${instanceId}`);
    }
    ensureRunDocument(this.store, {
      runId,
      workspaceId: instance.workspaceId,
      instanceId,
    });
    this.sessions.beginPass(instanceId, runId, allowedToolNames);
  }

  beginChatTurn(instanceId: string, runId: string | null = null): void {
    this.sessions.beginChat(instanceId, runId);
  }

  endTurn(instanceId: string): void {
    this.sessions.endTurn(instanceId);
  }

  validateToken(token: string): boolean {
    return this.sessions.instanceIdForToken(token) !== null;
  }

  getSessionToken(instanceId: string): string {
    return this.sessions.ensure(instanceId).token;
  }

  listToolsForToken(token: string): McpToolDescriptor[] {
    const { instanceId, access } = this.accessForToken(token);
    return this.registry.listMcpTools({ ...access, kindId: this.kindId(instanceId) });
  }

  async callToolForToken(
    token: string,
    input: CallToolInput,
  ): Promise<CallToolResult> {
    const { instanceId, access, session } = this.accessForToken(token);
    const instance = this.instances.get(instanceId);
    if (!instance) {
      throw new Error('Instance not found');
    }
    const run =
      session.runId !== null
        ? ensureRunDocument(this.store, {
            runId: session.runId,
            workspaceId: instance.workspaceId,
            instanceId,
          })
        : null;

    const tool = this.registry.get(input.name);
    const ctx = buildToolContext({
      instance,
      store: this.store,
      events: this.events,
      run,
      workspaceWideReadOnly: tool?.workspaceWide && tool.readOnly,
      services: this.packToolServices(instance),
      connections: this.connections,
      instances: this.instances,
    });

    const kindAccess: ToolAccessContext = {
      ...access,
      kindId: instance.kindId,
    };

    const recordedAt = new Date().toISOString();
    const redactedArgs = redactValue(input.arguments) as Record<
      string,
      unknown
    >;

    try {
      const result = await this.registry.call(
        input.name,
        input.arguments ?? {},
        ctx,
        kindAccess,
      );
      const resultSummary = summarizeToolResult(result);
      if (session.runId) {
        appendToolCall(this.store, session.runId, {
          name: input.name,
          arguments: redactedArgs,
          resultSummary,
          recordedAt,
        });
      }
      return {
        content: [
          {
            type: 'text',
            text: resultSummary,
          },
        ],
      };
    } catch (error) {
      const message =
        error instanceof ToolNotAllowedError
          ? error.code
          : error instanceof ToolNotFoundError
            ? error.code
            : error instanceof Error
              ? error.message
              : 'tool_failed';
      if (session.runId) {
        appendToolCall(this.store, session.runId, {
          name: input.name,
          arguments: redactedArgs,
          resultSummary: message,
          error: message,
          recordedAt,
        });
      }
      return {
        content: [{ type: 'text', text: message }],
        isError: true,
      };
    }
  }

  private packToolServices(instance: InstanceRecord): PackToolServices {
    return {
      browser: this.browser,
      readCommittedFile: async (path) => {
        const workspace = this.store.get(
          WORKSPACES_COLLECTION,
          instance.workspaceId,
        );
        return typeof workspace?.realPath === 'string'
          ? this.git.readCommittedFile(workspace.realPath, path)
          : null;
      },
      checkOutboundMail: (draft) =>
        this.mail.checkOutboundDraft({ kindId: instance.kindId, draft }),
      requestApproval: ({ actionTypeId, summary, draft }) => {
        const actionType = namespaceActionTypeId(instance.kindId, actionTypeId);
        const known = this.agents
          .getActionTypes(instance.kindId)
          .some((row) => row.namespacedId === actionType);
        if (!known) {
          throw new Error(`Unknown action type: ${actionType}`);
        }
        const approval = this.approvals.request({
          workspaceId: instance.workspaceId,
          instanceId: instance.id,
          kindId: instance.kindId,
          actionType,
          summary,
          draft,
        });
        this.passContext.markNeedsApproval(instance.id);
        return { approvalId: approval.id };
      },
    };
  }

  private kindId(instanceId: string): string {
    const instance = this.instances.get(instanceId);
    if (!instance) {
      throw new Error('Instance not found');
    }
    return instance.kindId;
  }

  private accessForToken(token: string): {
    instanceId: string;
    session: ReturnType<InstanceToolSessionStore['ensure']>;
    access: Omit<ToolAccessContext, 'kindId'>;
  } {
    const instanceId = this.sessions.instanceIdForToken(token);
    if (!instanceId) {
      throw new UnauthorizedToolTokenError();
    }
    const session = this.sessions.ensure(instanceId);
    if (session.token !== token) {
      throw new UnauthorizedToolTokenError();
    }
    return {
      instanceId,
      session,
      access: {
        mode: session.mode,
        allowedNames: session.allowedNames ?? undefined,
      },
    };
  }

  /** @internal tests register packs after service init */
  refreshRegistryFromAgents(): void {
    this.reloadPackTools();
  }
}

export class UnauthorizedToolTokenError extends Error {
  constructor() {
    super('Unauthorized');
    this.name = 'UnauthorizedToolTokenError';
  }
}