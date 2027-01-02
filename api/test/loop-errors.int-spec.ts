import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppModule } from '../src/app.module';
import { AgentSessionService } from '../src/core/agent-session/agent-session.service';
import { AgentsService } from '../src/core/agents/agents.service';
import { InstancesService } from '../src/core/instances/instances.service';
import { LoopService } from '../src/core/loop/loop.service';
import * as loopSettings from '../src/core/loop/loop-settings';
import { EventsService } from '../src/core/store/events.service';
import { StoreService } from '../src/core/store/store.service';
import { WorkspacesService } from '../src/core/workspaces/workspaces.service';
import { WriteLock } from '../src/core/workspaces/write-lock';
import { LoggingService } from '../src/logging/logging.service';
import { testPack } from './packs/test-pack';

const START = Date.parse('2026-12-10T12:00:00Z');
const TICK = 30_000;
const MINUTE = 60_000;

describe('errors in the background loop', () => {
  const previousAppHome = process.env.APP_HOME;
  let app: INestApplication;
  let agentId: string;

  /** The agent session is a fake, so all work a tick starts has ended when the next macrotask runs. */
  const tickAt = async (nowMs: number): Promise<void> => {
    const loop = app.get(LoopService);
    loop.setClockForTests(() => nowMs);
    loop.tickForTests();
    await new Promise((resolve) => setImmediate(resolve));
  };
  const errors = () =>
    app
      .get(LoggingService)
      .getRecentErrors()
      .map((entry) => entry.message);
  const passEvents = () =>
    app
      .get(EventsService)
      .list({ instanceId: agentId })
      .map((event) => event.type)
      .filter((type) => type.startsWith('pass.'));
  const locked = () => {
    throw new Error('database is locked');
  };
  const failWakeUp = () =>
    jest
      .spyOn(app.get(AgentSessionService), 'recheckSessionsAfterWake')
      .mockImplementation(locked);
  /** The first read of the settings after the tick has listed the agents is the one that starts a pass. */
  const failNextStart = () => {
    const instances = app.get(InstancesService);
    const agents = instances.list();
    jest.spyOn(instances, 'list').mockImplementationOnce(() => {
      jest.spyOn(loopSettings, 'readPlatformLoopConfig').mockImplementationOnce(locked);
      return agents;
    });
  };

  beforeEach(async () => {
    // Not removed afterwards: the log opens its file in here later on.
    const appHome = mkdtempSync(join(tmpdir(), 'agent-platform-test-'));
    process.env.APP_HOME = appHome;
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();

    const sessions = app.get(AgentSessionService);
    jest.spyOn(sessions, 'scheduleInstanceSession').mockImplementation(() => undefined);
    jest.spyOn(sessions, 'prompt').mockResolvedValue({ stopReason: 'end_turn', updates: [] });

    app.get(AgentsService).registerPackForTests({
      ...testPack,
      manifest: { ...testPack.manifest, requires: {} },
    });
    const folder = join(appHome, 'site');
    mkdirSync(folder);
    const workspace = app.get(WorkspacesService).create({ path: folder });
    agentId = app.get(InstancesService).create({
      workspaceId: workspace.id,
      kindId: 'test-pack',
    }).id;
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await app.close();
    process.env.APP_HOME = previousAppHome;
  });

  it('logs a store read that fails in a tick, and the next tick starts the agent', async () => {
    const read = jest.spyOn(app.get(StoreService), 'get').mockImplementation(locked);

    await tickAt(START);

    expect(errors()).toContain('Problem with the loop tick: database is locked');
    expect(passEvents()).toEqual([]);

    read.mockRestore();
    await tickAt(START + TICK);

    expect(passEvents()).toEqual(['pass.completed']);
  });

  it('logs an error while waking up, and later ticks start the agent as usual', async () => {
    await tickAt(START);
    failWakeUp();

    await tickAt(START + 10 * MINUTE);

    expect(errors()).toEqual(['Problem with waking up after sleep: database is locked']);
    expect(passEvents()).toEqual(['pass.completed']);

    jest.mocked(app.get(AgentSessionService).recheckSessionsAfterWake).mockRestore();
    await tickAt(START + 31 * MINUTE);

    expect(passEvents()).toEqual(['pass.completed', 'pass.completed']);
  });

  it('logs a failed start, and starts the agent at the next tick', async () => {
    failNextStart();

    await tickAt(START);

    expect(errors()).toEqual([`Problem with the pass of agent ${agentId}: database is locked`]);
    expect(passEvents()).toEqual(['pass.failed']);

    await tickAt(START + TICK);

    expect(passEvents()).toEqual(['pass.failed', 'pass.completed']);
  });

  it('starts the agent again when the failed start could not be recorded either', async () => {
    failNextStart();
    jest.spyOn(app.get(EventsService), 'record').mockImplementationOnce(locked);

    await tickAt(START);

    expect(errors()).toEqual([
      `Problem with recording the pass of agent ${agentId}: database is locked`,
      `Problem with the pass of agent ${agentId}: database is locked`,
    ]);

    await tickAt(START + TICK);

    expect(passEvents()).toEqual(['pass.completed']);
  });

  it('starts the agent again when the write lock could not be released after a pass', async () => {
    jest.spyOn(WriteLock.prototype, 'release').mockImplementationOnce(locked);

    await tickAt(START);

    expect(errors()).toEqual([`Problem with the pass of agent ${agentId}: database is locked`]);

    await tickAt(START + 31 * MINUTE);

    expect(passEvents()).toEqual(['pass.failed', 'pass.completed']);
  });
});
