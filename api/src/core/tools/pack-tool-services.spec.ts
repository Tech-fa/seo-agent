import { AgentsService } from '../agents/agents.service';
import { ApprovalsService } from '../approvals/approvals.service';
import { ChangesService } from '../changes/changes.service';
import { createConnectionsStub } from '../connections/test-connections-stub';
import { InstancesService } from '../instances/instances.service';
import type { AgentPack } from '../sdk';
import { EventsService } from '../store/events.service';
import { SqliteStore } from '../store/sqlite-store';
import { StoreService } from '../store/store.service';
import { createGitServiceForTests } from '../../../test/git-service-factory';
import { createBrowserServiceStub } from '../../../test/fixtures/browser-service-stub';
import { createMailServiceStub } from '../../../test/fixtures/mail-services-stub';
import { testPack } from '../../../test/packs/test-pack';
import { stubViewsService } from '../../../test/stub-views-service';
import { PassContextStore } from './pass-context.store';
import { ToolsService } from './tools.service';

const askingPack: AgentPack = {
  ...testPack,
  tools: [
    {
      name: 'ask',
      description: 'Ask for approval',
      inputSchema: { type: 'object' },
      handler: async (ctx, input) =>
        ctx.services!.requestApproval!({
          actionTypeId: String(input.actionTypeId),
          summary: 'Asked',
          draft: {},
        }),
    },
  ],
};

describe('requestApproval for pack tools', () => {
  let approvals: ApprovalsService;
  let ask: (actionTypeId: string) => Promise<string>;

  beforeEach(() => {
    const sqlite = new SqliteStore(':memory:');
    const store = new StoreService();
    store.attachForTests(sqlite);
    const events = new EventsService();
    events.attachForTests(sqlite);
    const agents = new AgentsService(store);
    agents.registerPackForTests(askingPack);
    const git = createGitServiceForTests(agents, events, store);
    const mail = createMailServiceStub();
    approvals = new ApprovalsService(store, events, agents, mail as never, git);
    const tools = new ToolsService(
      store,
      events,
      agents,
      new InstancesService(store, events, {} as never, agents, createConnectionsStub()),
      stubViewsService(),
      new PassContextStore(),
      new ChangesService(),
      git,
      createBrowserServiceStub(),
      mail,
      approvals,
    );
    tools.onModuleInit();
    store.put('instances', {
      id: 'inst-1',
      workspaceId: 'ws-1',
      kindId: testPack.manifest.id,
      state: { status: 'running' },
    });
    tools.beginPass('inst-1', 'run-1', ['test-pack.ask']);
    ask = async (actionTypeId) => {
      const result = await tools.callToolForToken(tools.getSessionToken('inst-1'), {
        name: 'test-pack.ask',
        arguments: { actionTypeId },
      });
      return result.content[0]!.text;
    };
  });

  it('queues an action type the pack declares', async () => {
    await ask('approval_action');

    expect(approvals.listPending()).toEqual([
      expect.objectContaining({ actionType: 'test-pack.approval_action' }),
    ]);
  });

  it('refuses an action type the pack does not declare', async () => {
    expect(await ask('change.revert')).toBe('Unknown action type: test-pack.change.revert');

    expect(approvals.listPending()).toEqual([]);
  });
});
