import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ModuleRef } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { SqliteStore } from '../store/sqlite-store';
import { StoreService } from '../store/store.service';
import { AgentsController } from './agents.controller';
import { AgentsService } from './agents.service';
import { testPack } from '../../../test/packs/test-pack';

describe('AgentsController (PATCH enabled)', () => {
  let controller: AgentsController;
  let store: StoreService;

  beforeEach(async () => {
    const dir = mkdtempSync(join(tmpdir(), 'agents-ctrl-'));
    const sqlite = new SqliteStore(join(dir, 'store.sqlite'));
    store = new StoreService();
    store.attachForTests(sqlite);

    const moduleRef = await Test.createTestingModule({
      providers: [
        AgentsService,
        StoreService,
        {
          provide: ModuleRef,
          useValue: {
            get: () => ({ reloadPackTools: () => undefined }),
          },
        },
      ],
      controllers: [AgentsController],
    })
      .overrideProvider(StoreService)
      .useValue(store)
      .compile();

    controller = moduleRef.get(AgentsController);
    const agents = moduleRef.get(AgentsService);
    agents.registerPackForTests(testPack);
  });

  it('disables and re-enables a valid kind', () => {
    const disabled = controller.patchKind('test-pack', {
      enabled: false,
    }) as import('./agents.service.interface').AgentKindListItem;
    expect(disabled.enabled).toBe(false);

    const doc = store.get('agent_kinds', 'code:test-pack');
    expect(doc?.enabled).toBe(false);

    const enabled = controller.patchKind('test-pack', {
      enabled: true,
    }) as import('./agents.service.interface').AgentKindListItem;
    expect(enabled.enabled).toBe(true);
  });
});