import { BadRequestException } from '@nestjs/common';
import { AgentsService } from '../agents/agents.service';
import { EventsService } from '../store/events.service';
import { SqliteStore } from '../store/sqlite-store';
import { StoreService } from '../store/store.service';
import { InstancesService } from '../instances/instances.service';
import { WorkspacesService } from '../workspaces/workspaces.service';
import { testPack } from '../../../test/packs/test-pack';
import { InstanceStreamService } from './instance-stream.service';
import { MessagesService, MAX_QUEUED_MESSAGES } from './messages.service';
import { TranscriptService } from './transcript.service';
import { createConnectionsStub } from '../connections/test-connections-stub';
import type { IAgentSessionService } from './agent-session.service.interface';

function buildInstances(sqlite: SqliteStore) {
  const store = new StoreService();
  store.attachForTests(sqlite);
  const events = new EventsService();
  events.attachForTests(sqlite);
  const agents = new AgentsService(store);
  agents.registerPackForTests(testPack);
  const okConnections = createConnectionsStub({
    missingConnections: () => [],
  });
  const partialInstances = {
    moduleId: 'instances' as const,
    pauseInstancesForWorkspace: jest.fn(),
    resumeInstancesForWorkspace: jest.fn(),
    archiveInstancesForWorkspace: jest.fn(),
  };
  const workspaces = new WorkspacesService(
    store,
    events,
    partialInstances as never,
  );
  workspaces.onModuleInit();
  const instances = new InstancesService(
    store,
    events,
    workspaces,
    agents,
    okConnections,
  );
  return { store, events, workspaces, instances };
}

describe('MessagesService (AC-2)', () => {
  it('queues messages during a pass and delivers after the turn ends', async () => {
    const sqlite = new SqliteStore(':memory:');
    const { events, workspaces, instances } = buildInstances(sqlite);
    const store = new StoreService();
    store.attachForTests(sqlite);
    const transcriptService = new TranscriptService(store);

    let inProgress = true;
    const settledListeners: Array<(instanceId: string, runId: string) => void> =
      [];

    const mockSessions: IAgentSessionService = {
      moduleId: 'agent-session',
      scheduleInstanceSession: jest.fn(),
      closeInstanceSession: jest.fn(),
      prompt: jest.fn(async () => ({ stopReason: 'end_turn', updates: [] })),
      cancelPrompt: jest.fn(),
      isPromptInProgress: jest.fn(() => inProgress),
      getActiveRunId: jest.fn().mockReturnValue('run-pass'),
      registerPromptSettledListener: jest.fn((listener) => {
        settledListeners.push(listener);
      }),
      recheckSessionsAfterWake: jest.fn(),
    };

    const messages = new MessagesService(
      instances,
      mockSessions,
      new InstanceStreamService(),
      events,
      transcriptService,
    );
    messages.onModuleInit();

    const workspace = workspaces.create({ path: process.cwd() });
    const instance = instances.create({
      workspaceId: workspace.id,
      kindId: 'test-pack',
    });
    instances.transitionState(instance.id, {
      status: 'running',
      taskId: 'task-1',
    });

    const queued = await messages.send(instance.id, { text: 'after pass' });
    expect(queued).toEqual({
      status: 'queued',
      queue: expect.arrayContaining([
        expect.objectContaining({ text: 'after pass' }),
      ]),
    });
    expect(mockSessions.prompt).not.toHaveBeenCalled();

    inProgress = false;
    for (const listener of settledListeners) {
      listener(instance.id, 'run-pass');
    }
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(mockSessions.prompt).toHaveBeenCalledWith(
      instance.id,
      expect.any(String),
      'after pass',
    );

    sqlite.close();
  });

  it('cancels the pass and delivers immediately when cancelPass is true', async () => {
    const sqlite = new SqliteStore(':memory:');
    const { events, workspaces, instances } = buildInstances(sqlite);
    const store = new StoreService();
    store.attachForTests(sqlite);
    const transcript = new TranscriptService(store);

    const mockSessions: IAgentSessionService = {
      moduleId: 'agent-session',
      scheduleInstanceSession: jest.fn(),
      closeInstanceSession: jest.fn(),
      prompt: jest.fn(async () => ({ stopReason: 'end_turn', updates: [] })),
      cancelPrompt: jest.fn(async () => undefined),
      isPromptInProgress: jest.fn().mockReturnValue(true),
      getActiveRunId: jest.fn().mockReturnValue('run-active'),
      registerPromptSettledListener: jest.fn(),
      recheckSessionsAfterWake: jest.fn(),
    };

    const messages = new MessagesService(
      instances,
      mockSessions,
      new InstanceStreamService(),
      events,
      transcript,
    );

    const workspace = workspaces.create({ path: process.cwd() });
    const instance = instances.create({
      workspaceId: workspace.id,
      kindId: 'test-pack',
    });
    instances.transitionState(instance.id, {
      status: 'running',
      taskId: 'task-1',
    });

    const result = await messages.send(instance.id, {
      text: 'interrupt now',
      cancelPass: true,
    });

    expect(mockSessions.cancelPrompt).toHaveBeenCalledWith(instance.id);
    expect(result).toMatchObject({ status: 'delivered' });
    expect(mockSessions.prompt).toHaveBeenCalledWith(
      instance.id,
      expect.any(String),
      'interrupt now',
    );

    const cancelled = events.list({
      instanceId: instance.id,
      type: 'run.cancelled',
      limit: 5,
    });
    expect(cancelled).toHaveLength(1);
    expect(cancelled[0]?.data).toMatchObject({ runId: 'run-active' });

    sqlite.close();
  });

  it('refuses more than 20 queued messages', async () => {
    const sqlite = new SqliteStore(':memory:');
    const { events, workspaces, instances } = buildInstances(sqlite);
    const store = new StoreService();
    store.attachForTests(sqlite);

    const mockSessions: IAgentSessionService = {
      moduleId: 'agent-session',
      scheduleInstanceSession: jest.fn(),
      closeInstanceSession: jest.fn(),
      prompt: jest.fn(),
      cancelPrompt: jest.fn(),
      isPromptInProgress: jest.fn().mockReturnValue(true),
      getActiveRunId: jest.fn().mockReturnValue('run'),
      registerPromptSettledListener: jest.fn(),
      recheckSessionsAfterWake: jest.fn(),
    };

    const messages = new MessagesService(
      instances,
      mockSessions,
      new InstanceStreamService(),
      events,
      new TranscriptService(store),
    );

    const workspace = workspaces.create({ path: process.cwd() });
    const instance = instances.create({
      workspaceId: workspace.id,
      kindId: 'test-pack',
    });

    for (let i = 0; i < MAX_QUEUED_MESSAGES; i++) {
      await messages.send(instance.id, { text: `m${i}` });
    }
    await expect(
      messages.send(instance.id, { text: 'one too many' }),
    ).rejects.toBeInstanceOf(BadRequestException);

    sqlite.close();
  });
});