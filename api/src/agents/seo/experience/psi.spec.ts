import { SqliteStore } from '../../../core/store/sqlite-store';
import { StoreService } from '../../../core/store/store.service';
import { psiLabOnly, psiWithPoorLcp } from './fixtures/psi-with-crux';
import { cwvFindingsFromFieldData } from './psi-findings';
import { parsePsiResponse } from './psi-parse';
import { storePsiDocument, SEO_PSI_COLLECTION } from './psi-store';
import { runPsiForUrls } from './run-psi';
import type { PsiClient } from './types';

describe('psi parse and store (AC-1)', () => {
  const workspaceId = 'ws-1';
  const instanceId = 'inst-1';
  const url = 'https://example.com/page';
  const fetchedAt = '2026-12-01T12:00:00.000Z';

  let store: StoreService;

  beforeEach(() => {
    const sqlite = new SqliteStore(':memory:');
    store = new StoreService();
    store.attachForTests(sqlite);
  });

  it('stores field metrics when present and lab scores always', () => {
    const { document, field } = parsePsiResponse(psiWithPoorLcp, {
      url,
      strategy: 'mobile',
      workspaceId,
      instanceId,
      fetchedAt,
    });
    expect(field).not.toBeNull();
    expect(field?.lcp?.p75).toBe(4500);
    expect(document.lab.performance).toBe(62);
    storePsiDocument(store, document);

    const stored = store.find(SEO_PSI_COLLECTION, { instanceId });
    expect(stored).toHaveLength(1);
    expect(stored[0]?.lab).toEqual(document.lab);
    expect(stored[0]?.field).toEqual(field);
  });

  it('stores lab scores when CrUX field data is absent', () => {
    const { document, field } = parsePsiResponse(psiLabOnly, {
      url,
      strategy: 'desktop',
      workspaceId,
      instanceId,
      fetchedAt,
    });
    expect(field).toBeNull();
    expect(document.lab.performance).toBe(78);
    storePsiDocument(store, document);
    const stored = store.get(SEO_PSI_COLLECTION, document.id);
    expect(stored?.rawHasFieldData).toBe(false);
    expect(stored?.lab).toEqual(document.lab);
  });

  it('raises a poor LCP finding with its value', async () => {
    const mockClient: PsiClient = {
      runPageSpeed: async (u, strategy) => {
        void u;
        void strategy;
        return psiWithPoorLcp;
      },
    };

    await runPsiForUrls({
      store,
      workspaceId,
      instanceId,
      urls: [url],
      client: mockClient,
      runId: 'psi-test',
    });

    const findings = store.find('seo_findings', { limit: 100 });
    const lcp = findings.find((f) => f.category === 'cwv-lcp');
    expect(lcp).toBeDefined();
    expect(lcp?.evidence).toMatchObject({ p75: 4500, metric: 'LCP' });
  });

  it('builds LCP finding directly from field data', () => {
    const { field } = parsePsiResponse(psiWithPoorLcp, {
      url,
      strategy: 'mobile',
      workspaceId,
      instanceId,
      fetchedAt,
    });
    const findings = cwvFindingsFromFieldData({
      runId: 'r1',
      url,
      field: field!,
      strategy: 'mobile',
    });
    expect(findings[0]?.category).toBe('cwv-lcp');
    expect(findings[0]?.evidence).toMatchObject({ p75: 4500 });
  });
});