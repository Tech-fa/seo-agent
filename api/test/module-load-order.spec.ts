// Must stay first: the platform modules import each other, and this order used to break injection.
import '../src/core/workspaces/workspaces.module';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Test } from '@nestjs/testing';
import { AppModule } from '../src/app.module';

describe('module load order', () => {
  const previousAppHome = process.env.APP_HOME;

  beforeAll(() => {
    // The app opens its log in here, also after the test. The shared home is gone by then.
    process.env.APP_HOME = mkdtempSync(join(tmpdir(), 'agent-platform-test-'));
  });

  afterAll(() => {
    process.env.APP_HOME = previousAppHome;
  });

  it('builds the app when the workspaces module is loaded first', async () => {
    const app = await Test.createTestingModule({ imports: [AppModule] }).compile();

    expect(app).toBeDefined();
    await app.close();
  });
});
