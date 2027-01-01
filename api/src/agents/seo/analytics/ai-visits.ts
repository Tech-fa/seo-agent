import { createHash } from 'node:crypto';
import type { IStoreService, StoreDocument } from '../../../core/sdk';
import { normalizeLandingPath } from '../experience/path-normalize';
import {
  addDays,
  computeDataThrough,
  formatIsoDate,
  parseIsoDate,
  subtractMonths,
} from '../search-console/dates';
import { hostFromDomainValue } from '../search-console/property-match';
import { assistantFor } from './ai-assistants';
import {
  ANALYTICS_FIRST_RUN_MONTHS,
  ANALYTICS_INCREMENTAL_OVERLAP_DAYS,
  SEO_ANALYTICS_PULL_STATE_COLLECTION,
  type AiSourceClient,
} from './types';

/** Visits by day, landing page and assistant. */
export const SEO_AI_VISIT_DAYS_COLLECTION = 'seo_ai_visit_days' as const;
/**
 * What the view shows of the last 28 days: every assistant, and the pages with most
 * visits. A view cannot say "last 28 days", and adds up at most 5,000 rows.
 */
export const SEO_AI_VISIT_SOURCES_COLLECTION = 'seo_ai_visit_sources' as const;
export const SEO_AI_VISIT_PAGES_COLLECTION = 'seo_ai_visit_pages' as const;
const TOP_PAGES = 100;
export const AI_VISITS_WINDOW_DAYS = 28;

const NOT_SET = '(not set)';

interface AiVisitDay {
  page: string;
  assistant: string;
  date: string;
  sessions: number;
  keyEvents: number;
}

function getState(store: IStoreService, instanceId: string): StoreDocument | null {
  return store.get(SEO_ANALYTICS_PULL_STATE_COLLECTION, `${instanceId}:ai-visits`);
}

/** Apart from the landing pages, so that a failure of one does not stop the other. */
export function areAiVisitsDue(
  store: IStoreService,
  instanceId: string,
  property: string,
  now: Date,
): boolean {
  const state = getState(store, instanceId);
  return state?.property !== property || state.through !== computeDataThrough(now);
}

/** Adds up the rows with the same key. */
function addUp(rows: AiVisitDay[], keyOf: (row: AiVisitDay) => string): AiVisitDay[] {
  const sums = new Map<string, AiVisitDay>();
  for (const row of rows) {
    const key = keyOf(row);
    const sum = sums.get(key);
    if (sum) {
      sum.sessions += row.sessions;
      sum.keyEvents += row.keyEvents;
    } else {
      sums.set(key, { ...row });
    }
  }
  return [...sums.values()];
}

export async function pullAiVisits(
  client: AiSourceClient,
  store: IStoreService,
  input: {
    instanceId: string;
    workspaceId: string;
    property: string;
    domainValue: string;
    now?: Date;
  },
): Promise<{ rowCount: number }> {
  const { instanceId, workspaceId, property } = input;
  const now = input.now ?? new Date();
  const through = computeDataThrough(now);
  const state = getState(store, instanceId);
  const isSameProperty = state?.property === property;
  const startDate = formatIsoDate(
    isSameProperty
      ? addDays(parseIsoDate(String(state.through)), -ANALYTICS_INCREMENTAL_OVERLAP_DAYS)
      : subtractMonths(now, ANALYTICS_FIRST_RUN_MONTHS),
  );

  const siteHost = hostFromDomainValue(input.domainValue);
  const days = addUp(
    (await client.runAiSourceReport({ property, startDate, endDate: through })).flatMap(
      (row): AiVisitDay[] => {
        const assistant = assistantFor(row.source, row.medium);
        const page = row.landingPagePlusQueryString.trim();
        return assistant
          ? [
              {
                // Without a landing page it is not a visit to the home page.
                page: page && page !== NOT_SET ? normalizeLandingPath(page, siteHost) : NOT_SET,
                assistant,
                date: row.date,
                sessions: row.sessions,
                keyEvents: row.keyEvents,
              },
            ]
          : [];
      },
    ),
    ({ page, assistant, date }) => [page, assistant, date].join('\n'),
  );

  const windowStart = formatIsoDate(addDays(parseIsoDate(through), 1 - AI_VISITS_WINDOW_DAYS));
  store.transaction((tx) => {
    const clear = (collection: string, from?: string): void => {
      tx.find(collection, {
        instanceId,
        filters: from ? [{ path: 'date', op: 'gte', value: from }] : [],
      }).forEach(({ id }) => tx.delete(collection, id));
    };
    const put = (collection: string, key: string[], row: Record<string, unknown>): void => {
      const id = createHash('sha256').update([instanceId, ...key].join('\n')).digest('hex');
      tx.put(collection, { id, workspaceId, instanceId, ...row });
    };

    // Google corrects recent days, and a row can disappear.
    clear(SEO_AI_VISIT_DAYS_COLLECTION, isSameProperty ? startDate : undefined);
    days.forEach((row) =>
      put(SEO_AI_VISIT_DAYS_COLLECTION, [row.page, row.assistant, row.date], { ...row }),
    );

    const recent = tx.find(SEO_AI_VISIT_DAYS_COLLECTION, {
      instanceId,
      filters: [{ path: 'date', op: 'gte', value: windowStart }],
    }) as unknown as AiVisitDay[];
    clear(SEO_AI_VISIT_SOURCES_COLLECTION);
    for (const { assistant, sessions, keyEvents } of addUp(recent, (row) => row.assistant)) {
      put(SEO_AI_VISIT_SOURCES_COLLECTION, [assistant], {
        assistant,
        sessions,
        keyEvents,
        from: windowStart,
        through,
      });
    }

    clear(SEO_AI_VISIT_PAGES_COLLECTION);
    const assistants = new Map<string, Set<string>>();
    for (const { page, assistant } of recent) {
      assistants.set(page, (assistants.get(page) ?? new Set()).add(assistant));
    }
    addUp(recent, (row) => row.page)
      .sort((a, b) => b.sessions - a.sessions)
      .slice(0, TOP_PAGES)
      .forEach(({ page, sessions, keyEvents }) =>
        put(SEO_AI_VISIT_PAGES_COLLECTION, [page], {
          page,
          sessions,
          keyEvents,
          assistants: [...(assistants.get(page) ?? [])].sort().join(', '),
        }),
      );

    tx.put(SEO_ANALYTICS_PULL_STATE_COLLECTION, {
      id: `${instanceId}:ai-visits`,
      workspaceId,
      instanceId,
      property,
      through,
    });
  });
  return { rowCount: days.length };
}
