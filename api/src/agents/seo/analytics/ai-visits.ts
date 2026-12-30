import { createHash } from 'node:crypto';
import type { IStoreService } from '../../../core/sdk';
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
/** The same for the last 28 days together, because a view cannot say "last 28 days". */
export const SEO_AI_VISITS_COLLECTION = 'seo_ai_visits' as const;
export const AI_VISITS_WINDOW_DAYS = 28;

const NOT_SET = '(not set)';

interface AiVisits {
  page: string;
  assistant: string;
  sessions: number;
  keyEvents: number;
}

type AiVisitDay = AiVisits & { date: string };

/** Adds up rows that are the same page and assistant (and day, when they have one). */
function addUp<T extends AiVisits & { date?: string }>(rows: T[]): T[] {
  const sums = new Map<string, T>();
  for (const row of rows) {
    const key = [row.page, row.assistant, row.date ?? ''].join('\n');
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
  const stateId = `${instanceId}:ai-visits`;
  const state = store.get(SEO_ANALYTICS_PULL_STATE_COLLECTION, stateId);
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
  );

  const windowStart = formatIsoDate(addDays(parseIsoDate(through), 1 - AI_VISITS_WINDOW_DAYS));
  store.transaction((tx) => {
    const clear = (collection: string, from?: string): void => {
      tx.find(collection, {
        instanceId,
        filters: from ? [{ path: 'date', op: 'gte', value: from }] : [],
      }).forEach(({ id }) => tx.delete(collection, id));
    };
    const put = (collection: string, row: AiVisits & { date?: string }): void => {
      const key = [instanceId, row.page, row.assistant, row.date ?? ''].join('\n');
      const id = createHash('sha256').update(key).digest('hex');
      tx.put(collection, { id, workspaceId, instanceId, ...row });
    };

    // Google corrects recent days, and a row can disappear.
    clear(SEO_AI_VISIT_DAYS_COLLECTION, isSameProperty ? startDate : undefined);
    days.forEach((row) => put(SEO_AI_VISIT_DAYS_COLLECTION, row));

    const recent = tx.find(SEO_AI_VISIT_DAYS_COLLECTION, {
      instanceId,
      filters: [{ path: 'date', op: 'gte', value: windowStart }],
    }) as unknown as AiVisitDay[];
    clear(SEO_AI_VISITS_COLLECTION);
    addUp(
      recent.map(({ page, assistant, sessions, keyEvents }): AiVisits => ({
        page,
        assistant,
        sessions,
        keyEvents,
      })),
    ).forEach((row) => put(SEO_AI_VISITS_COLLECTION, row));

    tx.put(SEO_ANALYTICS_PULL_STATE_COLLECTION, {
      id: stateId,
      workspaceId,
      instanceId,
      property,
      through,
    });
  });
  return { rowCount: days.length };
}
