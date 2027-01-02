import type { PackToolContext } from '../../../core/sdk';
import { SqliteStore } from '../../../core/store/sqlite-store';
import { StoreService } from '../../../core/store/store.service';
import { recordInspectCall } from '../search-console/inspect-quota';
import { storeInspection } from '../search-console/index-state';
import * as pullModule from '../search-console/pull';
import { MAX_URL_INSPECTIONS_PER_DAY, type SearchConsoleClient } from '../search-console/types';
import { indexCoverageTools } from './tools';
import type { IndexCoverageReport } from './types';

const SITE = 'https://www.example.com';
const PROPERTY = 'sc-domain:example.com';
const INSTANCE = 'inst';

const answer = (verdict: string, coverageState: string, pageFetchState: string) => ({
  data: { inspectionResult: { indexStatusResult: { verdict, coverageState, pageFetchState } } },
});
const INDEXED = answer('PASS', 'Indexed, not submitted in sitemap', 'SUCCESSFUL');
const SOFT_404 = answer('NEUTRAL', 'Soft 404', 'SOFT_404');
const NOT_FOUND = answer('NEUTRAL', 'Not found (404)', 'NOT_FOUND');

describe('inspections renewed by the index report', () => {
  let store: StoreService;
  let sitemap: string[];
  let google: Record<string, unknown>;
  let inspected: string[];

  const storeOn = (day: string, path: string, inspection: unknown, siteUrl = PROPERTY) => {
    jest.setSystemTime(new Date(`${day}T12:00:00.000Z`));
    storeInspection(store, {
      workspaceId: 'ws',
      instanceId: INSTANCE,
      url: `${SITE}${path}`,
      siteUrl,
      inspection,
    });
  };
  const reportInDecember = async (quota = MAX_URL_INSPECTIONS_PER_DAY) => {
    jest.setSystemTime(new Date('2026-12-16T12:00:00.000Z'));
    for (let left = MAX_URL_INSPECTIONS_PER_DAY; left > quota; left -= 1) {
      recordInspectCall(store, INSTANCE, 'ws');
    }
    const tool = indexCoverageTools.find(({ name }) => name === 'index_report')!;
    const ctx = { store, connections: {}, workspaceId: 'ws', instanceId: INSTANCE };
    return (await tool.handler(ctx as unknown as PackToolContext, {})) as IndexCoverageReport;
  };
  const paths = (entries: { url: string }[]) => entries.map(({ url }) => url.slice(SITE.length));

  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    store = new StoreService();
    store.attachForTests(new SqliteStore(':memory:'));
    store.put('instances', {
      id: INSTANCE,
      workspaceId: 'ws',
      kindId: 'seo',
      settings: { searchConsoleProperty: PROPERTY },
      profile: { domain: { value: 'www.example.com' } },
    });
    sitemap = [];
    google = {};
    inspected = [];
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (url) =>
      String(url).endsWith('/robots.txt')
        ? new Response('')
        : new Response(
            `<urlset>${sitemap.map((path) => `<url><loc>${SITE}${path}</loc></url>`).join('')}</urlset>`,
          ),
    );
    jest.spyOn(pullModule, 'createGoogleSearchConsoleClient').mockResolvedValue({
      inspectUrl: async (_siteUrl, url) => {
        const path = url.slice(SITE.length);
        inspected.push(path);
        return google[path] ?? NOT_FOUND;
      },
    } as Partial<SearchConsoleClient> as SearchConsoleClient);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('drops a deleted page from "indexed, but not in the sitemap"', async () => {
    storeOn('2026-01-01', '/deleted', INDEXED);

    const report = await reportInDecember();

    expect(report.indexedNotInSitemap).toEqual([]);
  });

  it('drops a deleted page from the soft 404s', async () => {
    storeOn('2026-01-01', '/deleted', SOFT_404);

    const report = await reportInDecember();

    expect(report.soft404s).toEqual([]);
  });

  it('keeps a page that Google still has, with its new inspection', async () => {
    storeOn('2026-01-01', '/kept', INDEXED);
    google['/kept'] = INDEXED;

    const report = await reportInDecember();

    expect(paths(report.indexedNotInSitemap)).toEqual(['/kept']);
    expect(report.indexedNotInSitemap[0]?.evidence.inspectedAt).toBe('2026-12-16T12:00:00.000Z');
  });

  it('takes sitemap pages and listed pages in turn, oldest inspection first', async () => {
    sitemap = ['/in-sitemap', '/new'];
    storeOn('2026-03-01', '/soft', SOFT_404);
    storeOn('2026-02-01', '/in-sitemap', INDEXED);
    storeOn('2026-01-01', '/indexed', INDEXED);

    await reportInDecember();

    expect(inspected).toEqual(['/new', '/indexed', '/in-sitemap', '/soft']);
  });

  it('stays within the daily quota and leaves the rest for a later report', async () => {
    storeOn('2026-02-01', '/second', INDEXED);
    storeOn('2026-01-01', '/first', INDEXED);

    const report = await reportInDecember(1);

    expect(inspected).toEqual(['/first']);
    expect(paths(report.indexedNotInSitemap)).toEqual(['/second']);
  });

  it('keeps the turn of a listed page on a site with more than 5,000 inspected pages', async () => {
    sitemap = Array.from({ length: 5001 }, (_, page) => `/page-${page}`);
    storeOn('2026-01-01', '/deleted', INDEXED);
    sitemap.forEach((path) => storeOn('2026-02-01', path, INDEXED));

    const report = await reportInDecember(1);

    expect(inspected).toEqual(['/deleted']);
    expect(report.sitemapNotIndexed).toEqual([]);
  });

  it('does not inspect a page again that is in neither the sitemap nor a list', async () => {
    storeOn('2026-01-01', '/gone', NOT_FOUND);

    await reportInDecember();

    expect(inspected).toEqual([]);
  });

  it('leaves out pages of an earlier property, which Google would refuse', async () => {
    storeOn('2026-01-01', '/old', INDEXED, 'sc-domain:earlier.example');

    const report = await reportInDecember();

    expect(inspected).toEqual([]);
    expect(report.indexedNotInSitemap).toEqual([]);
  });
});
