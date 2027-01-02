import { EventsService } from '../../../core/store/events.service';
import { SqliteStore } from '../../../core/store/sqlite-store';
import { StoreService } from '../../../core/store/store.service';
import { SEO_FINDINGS_COLLECTION } from '../crawl/persist';
import { decideIndexForUrl } from './decide';
import { SEO_INDEX_COVERAGE_COLLECTION, SEO_INDEX_DECISIONS_COLLECTION } from './types';

describe('index_decide (AC-2)', () => {
  let store: StoreService;
  const instanceId = 'inst-decide';
  const workspaceId = 'ws-decide';
  const url = 'https://www.example.com/not-indexed';

  beforeEach(() => {
    const backend = new SqliteStore(':memory:');
    store = new StoreService();
    store.attachForTests(backend);
    const events = new EventsService();
    events.attachForTests(backend);
    store.put(SEO_INDEX_COVERAGE_COLLECTION, {
      id: 'cov-1',
      instanceId,
      workspaceId,
      generatedAt: '2026-12-16T00:00:00.000Z',
      sitemapUrls: [url],
      sitemapNotIndexed: [{ url, evidence: { coverageState: 'Not indexed' } }],
      indexedNotInSitemap: [],
      orphans: [],
      soft404s: [],
      parameterDuplicates: [],
      inspectionsRotated: 0,
    });
  });

  it('refuses without a reason', () => {
    const result = decideIndexForUrl(store, instanceId, workspaceId, {
      url,
      decision: 'index',
    });
    expect(result).toEqual({
      ok: false,
      code: 'missing_reason',
      message: 'A reason is required for index decisions.',
    });
  });

  it('refuses unknown URLs', () => {
    const result = decideIndexForUrl(store, instanceId, workspaceId, {
      url: 'https://www.example.com/other',
      decision: 'index',
      reason: 'Important landing page',
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('unknown_url');
    }
  });

  it('records exclude decisions as recommendation findings', () => {
    const result = decideIndexForUrl(store, instanceId, workspaceId, {
      url,
      decision: 'exclude',
      reason: 'Faceted filter URL',
    });
    expect(result).toEqual(expect.objectContaining({ ok: true }));
    const [stored] = store.find(SEO_INDEX_DECISIONS_COLLECTION, { instanceId });
    expect(stored?.decision).toBe('exclude');
    const findings = store.find(SEO_FINDINGS_COLLECTION, { limit: 10 });
    expect(findings.some((f) => f.category === 'index-exclude')).toBe(true);
    expect(findings[0]?.recommendation).toBe(true);
  });

  const decide = (decision: 'index' | 'exclude', reason = 'Filter URL') =>
    decideIndexForUrl(store, instanceId, workspaceId, { url, decision, reason });

  it('takes the place of a decision stored before the id named the agent', () => {
    store.put(SEO_INDEX_DECISIONS_COLLECTION, {
      id: Buffer.from(url).toString('base64url'),
      instanceId,
      workspaceId,
      url,
      decision: 'index',
      reason: 'Old',
      decidedAt: '2026-12-01T00:00:00.000Z',
    });

    decide('exclude');

    const stored = store.find(SEO_INDEX_DECISIONS_COLLECTION, { instanceId });
    expect(stored.map((row) => row.decision)).toEqual(['exclude']);
  });

  it('keeps one finding when the same URL is excluded again', () => {
    const first = decide('exclude');
    const second = decide('exclude', 'Better reason');

    expect(second).toMatchObject({ findingId: (first as { findingId: string }).findingId });
    const findings = store.find(SEO_FINDINGS_COLLECTION, {});
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ state: 'open', evidence: { reason: 'Better reason' } });
  });

  it('settles the finding of that URL when the decision becomes index', () => {
    store.put(SEO_FINDINGS_COLLECTION, { id: 'other', state: 'open', fingerprint: 'index-exclude:https://x/' });
    const excluded = decide('exclude') as { findingId: string };

    decide('index');

    expect(store.get(SEO_FINDINGS_COLLECTION, excluded.findingId)).toMatchObject({
      state: 'fixed',
      category: 'index-exclude',
      resolvedAt: expect.any(String) as string,
    });
    expect(store.get(SEO_FINDINGS_COLLECTION, 'other')).toMatchObject({ state: 'open' });
  });

  it('opens a new finding when a URL is excluded after it was settled', () => {
    decide('exclude');
    decide('index');
    decide('exclude');

    const states = store.find(SEO_FINDINGS_COLLECTION, {}).map((f) => f.state);
    expect(states.sort()).toEqual(['fixed', 'open']);
  });
});
