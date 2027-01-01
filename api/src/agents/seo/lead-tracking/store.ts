import {
  NOT_MEASURED,
  type IStoreService,
  type PackViewableCollection,
  type StoreDocument,
} from '../../../core/sdk';
import {
  SEO_CRAWLS_COLLECTION,
  SEO_FINDINGS_COLLECTION,
  SEO_PAGES_COLLECTION,
} from '../crawl/persist';
import type { SeoFindingDocument } from '../crawl/types';
import { addDays } from '../search-console/dates';
import {
  groupLeadActions,
  isUnreadable,
  type PageWithLeadActions,
} from './lead-actions';
import { buildLeadTrackingReport } from './report';
import {
  LEAD_TRACKING_FINDING_CATEGORY,
  SEO_LEAD_TRACKING_COLLECTION,
  type KeyEventCheck,
  type LeadActionGroup,
  type LeadTrackingReport,
  type LeadTrackingStatus,
} from './types';

export interface LeadTrackingScope {
  workspaceId: string;
  instanceId: string;
}

export type LeadTrackingRecord = LeadTrackingReport & {
  check: KeyEventCheck | null;
};

/** An older GA4 answer says nothing about today. */
const MAX_ANSWER_AGE_DAYS = 7;

const NO_PROPERTY: KeyEventCheck = {
  property: null,
  checkedAt: '',
  keyEvents: [],
  events: [],
};

/** The stored answer, unless it is old or about another property than the linked one. */
function currentCheck(
  store: IStoreService,
  instanceId: string,
  stored: KeyEventCheck | null,
): KeyEventCheck | null {
  const instance = store.get('instances', instanceId);
  const settings = instance?.settings as { ga4Property?: unknown } | undefined;
  const linked = settings?.ga4Property ? String(settings.ga4Property) : null;
  if (instance && !linked) {
    return stored?.property === null ? stored : NO_PROPERTY;
  }
  if (!stored || (instance && stored.property !== linked)) {
    return null;
  }
  const oldest = addDays(new Date(), -MAX_ANSWER_AGE_DAYS).toISOString();
  return stored.property && stored.checkedAt < oldest ? null : stored;
}

export function getLeadTracking(
  store: IStoreService,
  instanceId: string,
): LeadTrackingRecord {
  const record = store.get(
    SEO_LEAD_TRACKING_COLLECTION,
    instanceId,
  ) as unknown as LeadTrackingRecord | null;
  const stored = record?.check ?? null;
  const check = currentCheck(store, instanceId, stored);
  if (record && check === stored) {
    return record;
  }
  return {
    ...buildLeadTrackingReport(
      check,
      record?.leadActions ?? null,
      record?.leadActionCount,
    ),
    check,
  };
}

/**
 * The lead actions of the last crawl. When it could not read a page that
 * carried one before, for example during an outage, what was known stays.
 */
function currentLeadActions(
  store: IStoreService,
  instanceId: string,
): { actions: LeadActionGroup[] | null; count?: number } {
  const pages = store.find(SEO_PAGES_COLLECTION, {
    instanceId,
    limit: 5000,
  }) as unknown as PageWithLeadActions[];
  const found = groupLeadActions(pages);
  if (found && found.length > 0) {
    return { actions: found };
  }

  const record = store.get(
    SEO_LEAD_TRACKING_COLLECTION,
    instanceId,
  ) as unknown as LeadTrackingRecord | null;
  const known = record?.leadActions ?? [];
  const unreadable = new Set(
    pages.filter((page) => isUnreadable(page.status)).map((page) => page.finalUrl),
  );
  const missed =
    !found ||
    known.some((action) => action.pages.some((page) => unreadable.has(page)));
  return missed && known.length > 0
    ? { actions: known, count: record?.leadActionCount }
    : { actions: found };
}

/** A zero says something about a page only when GA4 receives key events. */
function keyEventsAreMeasured(status: LeadTrackingStatus): boolean {
  return status === 'tracked';
}

/** The `unmeasuredFields` of a collection that stores key events in these fields. */
export function unmeasuredKeyEvents(
  ...fields: string[]
): NonNullable<PackViewableCollection['unmeasuredFields']> {
  return ({ store, instanceId }) =>
    keyEventsAreMeasured(getLeadTracking(store, instanceId).status) ? [] : fields;
}

/** Zero key events reads "not measured" while nothing is being measured. */
export function shownKeyEvents(
  value: number,
  status: LeadTrackingStatus,
): number | typeof NOT_MEASURED {
  return value === 0 && !keyEventsAreMeasured(status) ? NOT_MEASURED : value;
}

function findingId(instanceId: string): string {
  return `${LEAD_TRACKING_FINDING_CATEGORY}|${instanceId}`;
}

function syncFinding(
  store: IStoreService,
  scope: LeadTrackingScope,
  crawl: StoreDocument | undefined,
  check: KeyEventCheck | null,
  report: LeadTrackingReport,
): void {
  const id = findingId(scope.instanceId);
  const existing = store.get(
    SEO_FINDINGS_COLLECTION,
    id,
  ) as unknown as SeoFindingDocument | null;

  if (report.status === 'not_tracked') {
    const crawlId = String(crawl?.id ?? '');
    const reopened = existing?.state === 'fixed';
    const finding: SeoFindingDocument = {
      id,
      fingerprint: id,
      category: LEAD_TRACKING_FINDING_CATEGORY,
      severity: 'medium',
      url: String(crawl?.baseUrl ?? ''),
      recommendation: true,
      evidence: {
        summary: report.message,
        howToFix: report.howToFix,
        leadActionCount: report.leadActionCount,
        leadActions: report.leadActions,
        property: check?.property,
        windowStart: check?.windowStart,
        windowEnd: check?.windowEnd,
      },
      state: existing?.state === 'accepted' ? 'accepted' : 'open',
      crawlId,
      firstSeenCrawlId:
        existing && !reopened ? existing.firstSeenCrawlId : crawlId,
      lastSeenCrawlId: crawlId,
      resolvedAt: null,
    };
    store.put(SEO_FINDINGS_COLLECTION, { ...finding, ...scope });
    return;
  }

  const settled =
    report.status === 'tracked' || report.status === 'no_lead_actions';
  if (settled && existing?.state === 'open') {
    store.patch(SEO_FINDINGS_COLLECTION, id, {
      state: 'fixed',
      resolvedAt: new Date().toISOString(),
    });
  }
}

/**
 * Compares the stored GA4 answer with the stored crawl. Runs after either one
 * changes; pass `newCheck` when GA4 has just answered.
 */
export function refreshLeadTracking(
  store: IStoreService,
  scope: LeadTrackingScope,
  newCheck?: KeyEventCheck,
): LeadTrackingRecord {
  const { instanceId } = scope;
  const check = newCheck ?? getLeadTracking(store, instanceId).check;
  const [crawl] = store.find(SEO_CRAWLS_COLLECTION, {
    instanceId,
    sort: [{ path: 'finishedAt', direction: 'desc' }],
    limit: 1,
  });

  const { actions, count } = currentLeadActions(store, instanceId);
  const report = buildLeadTrackingReport(check, actions, count);
  store.put(SEO_LEAD_TRACKING_COLLECTION, {
    id: instanceId,
    ...scope,
    ...report,
    // One line for the views, which show a single field per row.
    advice: [report.message, ...report.howToFix].join(' '),
    check,
  });
  syncFinding(store, scope, crawl, check, report);
  return { ...report, check };
}
