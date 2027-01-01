import type { IStoreService } from '../../../core/sdk';
import { getLeadTracking, refreshLeadTracking } from '../lead-tracking/store';
import type { LeadTrackingScope } from '../lead-tracking/store';
import {
  LEAD_TRACKING_WINDOW_DAYS,
  type Ga4EventCount,
} from '../lead-tracking/types';
import { addDays, formatIsoDate, localDayKey } from '../search-console/dates';
import type { Ga4Client, Ga4EventRow } from './types';

function counts(
  rows: Ga4EventRow[],
  field: 'count' | 'keyEvents',
): Ga4EventCount[] {
  return rows
    .filter((row) => row.name !== '' && row[field] > 0)
    .map((row) => ({ name: row.name, count: row[field] }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

/**
 * Asks GA4, once a day, which events it received in the last 28 days, today
 * included. When GA4 fails this throws, the last answer for the same property
 * stays, and the next run asks again.
 */
export async function checkKeyEvents(
  client: Pick<Ga4Client, 'runEventReport'>,
  store: IStoreService,
  input: LeadTrackingScope & { property: string; now: Date },
): Promise<void> {
  const { property, now, workspaceId, instanceId } = input;
  const last = getLeadTracking(store, instanceId).check;
  if (last?.property !== property) {
    // Until GA4 answers for this property, the record must not show another's.
    refreshLeadTracking(store, { workspaceId, instanceId });
  } else if (localDayKey(new Date(last.checkedAt)) === localDayKey(now)) {
    return;
  }

  const windowStart = formatIsoDate(addDays(now, 1 - LEAD_TRACKING_WINDOW_DAYS));
  const windowEnd = formatIsoDate(now);
  const rows = await client.runEventReport({
    property,
    startDate: windowStart,
    endDate: windowEnd,
  });
  refreshLeadTracking(
    store,
    { workspaceId, instanceId },
    {
      property,
      checkedAt: now.toISOString(),
      windowStart,
      windowEnd,
      keyEvents: counts(rows, 'keyEvents'),
      events: counts(rows, 'count'),
    },
  );
}

/** Records that nothing can be checked, so views and tools can say why. */
export function recordNoProperty(
  store: IStoreService,
  scope: LeadTrackingScope,
  now: Date,
): void {
  refreshLeadTracking(store, scope, {
    property: null,
    checkedAt: now.toISOString(),
    keyEvents: [],
    events: [],
  });
}
