import type { PackChangeContext } from '../../../core/sdk';
import { advanceChangeLifecycle } from '../../../core/changes/change-lifecycle';
import { SqliteStore } from '../../../core/store/sqlite-store';
import { StoreService } from '../../../core/store/store.service';
import { SEO_INDEX_STATE_COLLECTION } from '../search-console/types';
import { computeObservationWindow } from './window';
import { seoPageRankEvaluator } from './rank-evaluator';
import { setLiveCheckDepsForTests, resetLiveCheckDepsForTests } from './live-check';

describe('seo rank observation window (AC-2)', () => {
  afterEach(() => {
    resetLiveCheckDepsForTests();
  });

  it('starts at first crawl after live and lasts 21 days', () => {
    const window = computeObservationWindow({
      liveAtIso: '2026-01-01T10:00:00.000Z',
      firstCrawlAtIso: '2026-01-04T08:00:00.000Z',
    });
    expect(window.startAt).toBe('2026-01-04T00:00:00.000Z');
    expect(window.endAt).toBe('2026-01-25T23:59:59.999Z');
  });

  it('falls back to 7 days after live when there is no crawl', () => {
    const window = computeObservationWindow({
      liveAtIso: '2026-01-01T10:00:00.000Z',
      firstCrawlAtIso: null,
    });
    expect(window.startAt).toBe('2026-01-08T00:00:00.000Z');
    expect(window.endAt).toBe('2026-01-29T23:59:59.999Z');
  });

  it('goes stuck when never live within 48 hours', async () => {
    let checks = 0;
    setLiveCheckDepsForTests({
      fetchPage: async () => null,
    });

    const store = new StoreService();
    store.attachForTests(new SqliteStore(':memory:'));

    const record = {
      id: 'c1',
      workspaceId: 'ws-1',
      instanceId: 'ins-1',
      kindId: 'seo',
      changeKind: 'page',
      files: [],
      targets: ['https://www.example.com/'],
      commitSha: 'sha',
      message: 'm',
      pushed: true,
      state: 'pending_live' as const,
      liveChecksStartedAt: '2026-01-01T00:00:00.000Z',
      nextLiveCheckAt: '2026-01-01T00:00:00.000Z',
      recordedAt: '2026-01-01T00:00:00.000Z',
      baseline: {},
    };

    const ctx: PackChangeContext = {
      store,
      workspaceId: 'ws-1',
      instanceId: 'ins-1',
      changeId: 'c1',
      change: {
        changeId: 'c1',
        workspaceId: 'ws-1',
        instanceId: 'ins-1',
        kindId: 'seo',
        changeKind: 'page',
        files: [],
        targets: ['https://www.example.com/'],
        commitSha: 'sha',
        message: 'm',
        pushed: true,
      },
    };

    const evaluator = {
      ...seoPageRankEvaluator,
      isLive: async () => {
        checks += 1;
        return false;
      },
    };

    let nowMs = Date.parse('2026-01-01T00:00:00.000Z');
    let result = await advanceChangeLifecycle(record, evaluator, ctx, nowMs);
    expect(result.record.state).toBe('pending_live');

    nowMs += 15 * 60 * 1000;
    result = await advanceChangeLifecycle(result.record, evaluator, ctx, nowMs);
    expect(result.record.state).toBe('pending_live');
    expect(checks).toBe(2);

    nowMs = Date.parse('2026-01-03T00:00:01.000Z');
    result = await advanceChangeLifecycle(result.record, evaluator, ctx, nowMs);
    expect(result.record.state).toBe('stuck');
  });

  it('sets window from crawl inspection after live on second check', async () => {
    const store = new StoreService();
    store.attachForTests(new SqliteStore(':memory:'));
    store.put(SEO_INDEX_STATE_COLLECTION, {
      id: 'idx1',
      workspaceId: 'ws-1',
      instanceId: 'ins-1',
      url: 'https://www.example.com/',
      inspection: {
        indexStatusResult: { lastCrawlTime: '2026-01-04T12:00:00.000Z' },
      },
    });

    let checks = 0;
    const evaluator = {
      ...seoPageRankEvaluator,
      isLive: async () => {
        checks += 1;
        return checks >= 2;
      },
      window: seoPageRankEvaluator.window,
    };

    const record = {
      id: 'c2',
      workspaceId: 'ws-1',
      instanceId: 'ins-1',
      kindId: 'seo',
      changeKind: 'page',
      files: [],
      targets: ['https://www.example.com/'],
      commitSha: 'sha',
      message: 'm',
      pushed: true,
      state: 'pending_live' as const,
      liveChecksStartedAt: '2026-01-01T00:00:00.000Z',
      nextLiveCheckAt: '2026-01-01T00:00:00.000Z',
      recordedAt: '2026-01-01T00:00:00.000Z',
      baseline: {},
    };

    const ctx: PackChangeContext = {
      store,
      workspaceId: 'ws-1',
      instanceId: 'ins-1',
      changeId: 'c2',
      change: {
        changeId: 'c2',
        workspaceId: 'ws-1',
        instanceId: 'ins-1',
        kindId: 'seo',
        changeKind: 'page',
        files: [],
        targets: ['https://www.example.com/'],
        commitSha: 'sha',
        message: 'm',
        pushed: true,
      },
    };

    let nowMs = Date.parse('2026-01-01T00:00:00.000Z');
    let result = await advanceChangeLifecycle(record, evaluator, ctx, nowMs);
    expect(result.called?.isLive).toBe(true);
    expect(result.record.state).toBe('pending_live');

    nowMs += 15 * 60 * 1000;
    result = await advanceChangeLifecycle(result.record, evaluator, ctx, nowMs);
    expect(result.record.state).toBe('observing');
    expect(result.record.liveAt).toBeDefined();
    expect(result.record.window?.startAt).toBe('2026-01-04T00:00:00.000Z');
    expect(result.record.window?.endAt).toBe('2026-01-25T23:59:59.999Z');
  });
});