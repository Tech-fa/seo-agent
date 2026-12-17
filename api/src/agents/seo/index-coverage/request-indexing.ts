import type { IBrowserService, IInstancesService, IStoreService } from '../../../core/sdk';
import { SEO_INDEX_STATE_COLLECTION } from '../search-console/types';
import { SEO_PAGES_COLLECTION } from '../crawl/persist';
import type { PageFacts } from '../crawl/types';
import { isIndexedByGoogle } from './inspection';
import {
  INDEX_FOLLOWUP_MAX_DAYS,
  INDEX_REQUEST_BUDGET_LIMIT,
  SEO_INDEX_DECISIONS_COLLECTION,
  SEO_INDEX_FOLLOWUPS_COLLECTION,
} from './types';
import { normalizeComparableUrl } from './url-normalize';

export const INDEX_REQUEST_BUDGET_KEY = 'seo.indexRequest';

export type RequestIndexingRefusalCode =
  | 'over_budget'
  | 'not_eligible'
  | 'no_decision'
  | 'login_required';

export interface BrowserIndexingFlowResult {
  ok: true;
  outcome: 'requested';
}

export interface BrowserIndexingFlowLoginWall {
  ok: false;
  code: 'login_required';
  url: string;
}

export type BrowserIndexingFlow = (
  browser: IBrowserService,
  workspaceId: string,
  instanceId: string,
  url: string,
  propertyUrl: string,
) => Promise<BrowserIndexingFlowResult | BrowserIndexingFlowLoginWall>;

export interface InspectUrlFn {
  (
    url: string,
  ): Promise<{ inspectedAt: string; inspection: unknown; refused?: boolean }>;
}

function loadPage(store: IStoreService, url: string): PageFacts | null {
  const normalized = normalizeComparableUrl(url);
  if (!normalized) {
    return null;
  }
  const pages = store.find(SEO_PAGES_COLLECTION, {
    limit: 5000,
  }) as unknown as PageFacts[];
  for (const page of pages) {
    const key = normalizeComparableUrl(page.finalUrl ?? page.url);
    if (key === normalized) {
      return page;
    }
  }
  return null;
}

function isIndexablePage(page: PageFacts | null): boolean {
  if (!page || page.status !== 200) {
    return false;
  }
  const robots = `${page.metaRobots ?? ''} ${page.xRobotsTag ?? ''}`.toLowerCase();
  if (robots.includes('noindex')) {
    return false;
  }
  return true;
}

export interface RequestIndexingParams {
  store: IStoreService;
  instances: IInstancesService;
  instanceId: string;
  workspaceId: string;
  url: string;
  sitemapUrls: string[];
  propertyUrl: string;
  browser: IBrowserService;
  browserFlow: BrowserIndexingFlow;
  inspectUrl: InspectUrlFn;
}

export async function runRequestIndexing(
  params: RequestIndexingParams,
): Promise<
  | { ok: true; followupId: string }
  | { ok: false; code: RequestIndexingRefusalCode; message: string; url?: string }
> {
  const normalized = normalizeComparableUrl(params.url);
  if (!normalized) {
    return {
      ok: false,
      code: 'not_eligible',
      message: 'URL is invalid.',
    };
  }

  const left = params.instances.budgetLeft(
    params.instanceId,
    INDEX_REQUEST_BUDGET_KEY,
    'day',
    INDEX_REQUEST_BUDGET_LIMIT,
  );
  if (left <= 0) {
    return {
      ok: false,
      code: 'over_budget',
      message: 'Indexing request daily budget exhausted.',
    };
  }

  const decisionId = Buffer.from(normalized).toString('base64url');
  const decision = params.store.get(SEO_INDEX_DECISIONS_COLLECTION, decisionId);
  if (!decision || decision.decision !== 'index') {
    return {
      ok: false,
      code: 'no_decision',
      message: 'URL does not have an index decision.',
    };
  }

  const sitemapSet = new Set(
    params.sitemapUrls
      .map((u) => normalizeComparableUrl(u))
      .filter((u): u is string => Boolean(u)),
  );
  if (!sitemapSet.has(normalized)) {
    return {
      ok: false,
      code: 'not_eligible',
      message: 'URL is not in the sitemap.',
    };
  }

  const page = loadPage(params.store, normalized);
  if (!isIndexablePage(page)) {
    return {
      ok: false,
      code: 'not_eligible',
      message: 'URL is not a live indexable 200 page.',
    };
  }

  const flow = await params.browserFlow(
    params.browser,
    params.workspaceId,
    params.instanceId,
    normalized,
    params.propertyUrl,
  );
  if (!flow.ok) {
    params.instances.transitionState(params.instanceId, {
      status: 'waiting',
      reason: 'login',
      detail: 'Search Console needs sign-in to request indexing.',
    });
    return {
      ok: false,
      code: 'login_required',
      message: 'Search Console login required.',
      url: flow.url,
    };
  }

  params.instances.incrementBudget(
    params.instanceId,
    INDEX_REQUEST_BUDGET_KEY,
    'day',
  );

  const requestedAt = new Date().toISOString();
  const followupId = decisionId;
  params.store.put(SEO_INDEX_FOLLOWUPS_COLLECTION, {
    id: followupId,
    instanceId: params.instanceId,
    workspaceId: params.workspaceId,
    url: normalized,
    requestedAt,
    inspectDays: 0,
  });

  await params.inspectUrl(normalized);

  return { ok: true, followupId };
}

export async function advanceIndexingFollowups(
  store: IStoreService,
  instanceId: string,
  inspectUrl: InspectUrlFn,
  now = new Date(),
): Promise<{ completed: number; inspected: number }> {
  const pending = store.find(SEO_INDEX_FOLLOWUPS_COLLECTION, {
    instanceId,
    limit: 100,
  }) as unknown as Array<{
    id: string;
    url: string;
    requestedAt: string;
    lastInspectedAt?: string;
    inspectDays: number;
    completedAt?: string;
  }>;

  let completed = 0;
  let inspected = 0;

  for (const row of pending) {
    if (row.completedAt) {
      continue;
    }
    const last = row.lastInspectedAt ?? row.requestedAt;
    const lastDay = last.slice(0, 10);
    const today = now.toISOString().slice(0, 10);
    if (lastDay === today && row.inspectDays > 0) {
      continue;
    }

    const result = await inspectUrl(row.url);
    if (result.refused) {
      continue;
    }
    inspected += 1;

    const inspectDays = row.inspectDays + 1;
    const indexed = isIndexedByGoogle(result.inspection);
    const docId = Buffer.from(row.url).toString('base64url');
    const existing = store.get(SEO_INDEX_STATE_COLLECTION, docId);
    store.put(SEO_INDEX_STATE_COLLECTION, {
      ...(existing ?? {}),
      id: docId,
      instanceId,
      url: row.url,
      inspectedAt: result.inspectedAt,
      inspection: result.inspection,
    });

    if (indexed) {
      store.patch(SEO_INDEX_FOLLOWUPS_COLLECTION, row.id, {
        completedAt: now.toISOString(),
        outcome: 'indexed',
        inspectDays,
        lastInspectedAt: result.inspectedAt,
      });
      completed += 1;
      continue;
    }

    if (inspectDays >= INDEX_FOLLOWUP_MAX_DAYS) {
      store.patch(SEO_INDEX_FOLLOWUPS_COLLECTION, row.id, {
        completedAt: now.toISOString(),
        outcome: 'timeout',
        inspectDays,
        lastInspectedAt: result.inspectedAt,
      });
      completed += 1;
      continue;
    }

    store.patch(SEO_INDEX_FOLLOWUPS_COLLECTION, row.id, {
      inspectDays,
      lastInspectedAt: result.inspectedAt,
    });
  }

  return { completed, inspected };
}