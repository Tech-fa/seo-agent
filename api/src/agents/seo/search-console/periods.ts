import type { IStoreService } from '../../../core/sdk';
import { getDataDates } from './breakdowns';
import { addDays, formatIsoDate, parseIsoDate } from './dates';
import { getPullState, maxStoredRankingDate } from './rankings-store';

export const WINDOW_DAYS = 28;

export interface Period {
  startDate: string;
  endDate: string;
}

/** The 28 days that end on `dataThrough`, and the 28 days before them. */
export function periodsUntil(dataThrough: string): { current: Period; previous: Period } {
  const back = (days: number): string => formatIsoDate(addDays(parseIsoDate(dataThrough), -days));
  return {
    current: { startDate: back(WINDOW_DAYS - 1), endDate: dataThrough },
    previous: { startDate: back(2 * WINDOW_DAYS - 1), endDate: back(WINDOW_DAYS) },
  };
}

export function isInPeriod(date: string, { startDate, endDate }: Period): boolean {
  return date >= startDate && date <= endDate;
}

/** The last day of the stored queries for which Google had data. */
export function rankingsThrough(store: IStoreService, instanceId: string): string | null {
  const { dataThrough = null } = getPullState(store, instanceId);
  const { last } = getDataDates(store, instanceId);
  return dataThrough && last && last < dataThrough ? last : dataThrough;
}

/**
 * The day on which a comparison of Search Console figures ends, or null without any.
 * Days without any row at the end count: a site that vanished has none.
 */
export function lastDayWithFigures(store: IStoreService, instanceId: string): string | null {
  const pulled = rankingsThrough(store, instanceId);
  const lastRow = maxStoredRankingDate(store, instanceId);
  return pulled && lastRow && lastRow > pulled ? lastRow : (pulled ?? lastRow);
}
