import { EventsService } from '../../../core/store/events.service';
import { SqliteStore } from '../../../core/store/sqlite-store';
import { StoreService } from '../../../core/store/store.service';
import { SEO_FINDINGS_COLLECTION } from '../crawl/persist';
import { decideIndexForUrl } from './decide';
import { SEO_INDEX_COVERAGE_COLLECTION, SEO_INDEX_DECISIONS_COLLECTION } from './types';

describe('index.decide (AC-2)', () => {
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
    const id = Buffer.from(url).toString('base64url');
    const stored = store.get(SEO_INDEX_DECISIONS_COLLECTION, id);
    expect(stored?.decision).toBe('exclude');
    const findings = store.find(SEO_FINDINGS_COLLECTION, { limit: 10 });
    expect(findings.some((f) => f.category === 'index-exclude')).toBe(true);
    expect(findings[0]?.recommendation).toBe(true);
  });
});