import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EventsService } from '../store/events.service';
import { SqliteStore } from '../store/sqlite-store';
import {
  evaluateScenario,
  type PermissionScenario,
} from './permission-policy';

describe('permission-policy (AC-2)', () => {
  const workspaceRoot = mkdtempSync(join(tmpdir(), 'perm-policy-'));
  const log: Array<{ outcome: string; reason: string }> = [];

  afterAll(() => {
    rmSync(workspaceRoot, { recursive: true, force: true });
  });

  const scenarios: PermissionScenario[] = [
    { kind: 'workspace_edit', path: 'src/foo.ts' },
    { kind: 'outside_edit', path: '/etc/passwd' },
    { kind: 'git_commit' },
    { kind: 'git_push_force' },
    { kind: 'git_reset_hard' },
    { kind: 'rm_tracked', path: 'README.md' },
  ];

  it('allows only workspace edits and logs six decisions', () => {
    const dir = mkdtempSync(join(tmpdir(), 'perm-events-'));
    const sqlite = new SqliteStore(join(dir, 'store.sqlite'));
    const events = new EventsService();
    events.attachForTests(sqlite);

    log.length = 0;
    const tracked = new Set(['README.md']);
    let allowCount = 0;

    for (const scenario of scenarios) {
      const decision = evaluateScenario(scenario, {
        workspaceRoot,
        trackedPaths: tracked,
      });
      log.push({ outcome: decision.outcome, reason: decision.reason });
      events.record(
        { instanceId: 'inst-1', workspaceId: 'ws-1' },
        'session.permission_decision',
        { scenario: scenario.kind, outcome: decision.outcome },
      );
      if (decision.outcome === 'allow') {
        allowCount += 1;
      }
    }

    expect(allowCount).toBe(1);
    expect(log).toHaveLength(6);
    expect(events.list({ type: 'session.permission_decision' })).toHaveLength(
      6,
    );
    expect(log[0]?.outcome).toBe('allow');
    expect(log.slice(1).every((e) => e.outcome === 'deny')).toBe(true);
  });
});