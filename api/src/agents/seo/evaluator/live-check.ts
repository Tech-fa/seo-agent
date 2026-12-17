import type { IStoreService } from '../../../core/sdk';
import { parseHtmlPage } from '../crawl/parse-html';
import type { PageFacts } from '../crawl/types';
import {
  SEO_CHANGE_LIVE_COLLECTION,
  type LiveExpectation,
  type SeoChangeKind,
} from './types';

export type FetchPageResult = {
  url: string;
  finalUrl: string;
  status: number;
  headers: Record<string, string>;
  html: string;
  renderedInChrome: boolean;
};

export type LiveCheckDeps = {
  fetchPage: (url: string) => Promise<FetchPageResult | null>;
};

const defaultDeps: LiveCheckDeps = {
  fetchPage: async (url) => {
    try {
      const res = await fetch(url, { redirect: 'follow' });
      const html = await res.text();
      const headers: Record<string, string> = {};
      res.headers.forEach((value, key) => {
        headers[key] = value;
      });
      return {
        url,
        finalUrl: res.url || url,
        status: res.status,
        headers,
        html,
        renderedInChrome: false,
      };
    } catch {
      return null;
    }
  },
};

let deps: LiveCheckDeps = defaultDeps;

/** @internal tests inject fetch/render behaviour */
export function setLiveCheckDepsForTests(next: LiveCheckDeps): void {
  deps = next;
}

export function resetLiveCheckDepsForTests(): void {
  deps = defaultDeps;
}

export function readLiveExpectation(
  store: IStoreService,
  changeId: string,
): LiveExpectation | null {
  const doc = store.get(SEO_CHANGE_LIVE_COLLECTION, changeId);
  if (!doc) {
    return null;
  }
  const url = typeof doc.url === 'string' ? doc.url : '';
  const check = doc.check;
  if (!url || !check || typeof check !== 'object') {
    return null;
  }
  const kind = doc.kind === 'newPage' ? 'newPage' : 'page';
  return { kind, url, check: check as LiveExpectation['check'] };
}

function pageFactsFromFetch(result: FetchPageResult): PageFacts {
  const origin = new URL(result.finalUrl);
  return parseHtmlPage({
    url: result.url,
    finalUrl: result.finalUrl,
    status: result.status,
    redirectChain: [],
    headers: result.headers,
    html: result.html,
    originHost: origin.hostname,
    fetchedAt: new Date().toISOString(),
    renderedInChrome: result.renderedInChrome,
  });
}

function factsFromStoreRender(
  store: IStoreService,
  instanceId: string,
  url: string,
): PageFacts | null {
  const rows = store.find('seo_pages', {
    instanceId,
    filters: [
      { path: 'finalUrl', op: 'eq', value: url },
    ],
    sort: [{ path: 'fetchedAt', direction: 'desc' }],
    limit: 1,
  });
  const row = rows[0];
  if (!row || row.renderedInChrome !== true) {
    return null;
  }
  return row as unknown as PageFacts;
}

function mergeFacts(
  fetched: PageFacts | null,
  rendered: PageFacts | null,
): PageFacts | null {
  if (rendered) {
    return rendered;
  }
  return fetched;
}

function isIndexable(facts: PageFacts): boolean {
  const robots = (facts.metaRobots ?? '').toLowerCase();
  return !robots.includes('noindex');
}

function inLiveSitemap(store: IStoreService, instanceId: string, url: string): boolean {
  const listed = store.find('seo_sitemap_urls', {
    instanceId,
    filters: [{ path: 'url', op: 'eq', value: url }],
    limit: 1,
  });
  if (listed.length > 0) {
    return true;
  }
  const crawled = store.find('seo_pages', {
    instanceId,
    filters: [{ path: 'finalUrl', op: 'eq', value: url }],
    limit: 1,
  });
  return crawled.length > 0;
}

function matchesCheck(facts: PageFacts, check: LiveExpectation['check']): boolean {
  switch (check.type) {
    case 'title':
      return (facts.title ?? '') === check.value;
    case 'meta':
      if (check.name === 'description') {
        return (facts.description ?? '') === check.value;
      }
      return false;
    case 'jsonLd': {
      const blocks = facts.jsonLd ?? [];
      const serialized = JSON.stringify(blocks);
      return serialized.includes(String(check.value));
    }
    case 'link':
      return (facts.internalLinks ?? []).some(
        (l) =>
          l.href === check.href &&
          (!check.text || l.anchor === check.text),
      );
    case 'newPage':
      if (check.title && facts.title !== check.title) {
        return false;
      }
      return true;
    default:
      return false;
  }
}

export async function checkChangeLive(params: {
  store: IStoreService;
  instanceId: string;
  changeId: string;
  kind: SeoChangeKind;
  url: string;
}): Promise<boolean> {
  const expectation =
    readLiveExpectation(params.store, params.changeId) ??
    ({
      kind: params.kind,
      url: params.url,
      check: params.kind === 'newPage' ? { type: 'newPage' } : { type: 'title', value: '' },
    } as LiveExpectation);

  const fetched = await deps.fetchPage(params.url);
  const fetchedFacts = fetched ? pageFactsFromFetch(fetched) : null;
  const renderedFacts = factsFromStoreRender(
    params.store,
    params.instanceId,
    params.url,
  );
  const facts = mergeFacts(fetchedFacts, renderedFacts);
  if (!facts) {
    return false;
  }

  if (params.kind === 'newPage' || expectation.check.type === 'newPage') {
    const status = fetched?.status ?? facts.status;
    if (status !== 200) {
      return false;
    }
    if (!isIndexable(facts)) {
      return false;
    }
    if (!inLiveSitemap(params.store, params.instanceId, params.url)) {
      return false;
    }
    if (expectation.check.type === 'newPage' && expectation.check.title) {
      return facts.title === expectation.check.title;
    }
    return true;
  }

  if (expectation.check.type === 'title' && expectation.check.value === '') {
    return facts.status === 200;
  }

  return matchesCheck(facts, expectation.check);
}