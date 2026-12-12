import type { InstanceBudgetCounters } from './instance.types';

function localDayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function isoWeekKey(date: Date): string {
  const utc = new Date(
    Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()),
  );
  const day = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const week = Math.ceil(
    ((utc.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7,
  );
  return `${utc.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

export function periodKeys(now = new Date()): { day: string; week: string } {
  return { day: localDayKey(now), week: isoWeekKey(now) };
}

export function incrementBudgetCounter(
  counters: InstanceBudgetCounters,
  budgetKey: string,
  period: 'day' | 'week',
  now = new Date(),
): InstanceBudgetCounters {
  const keys = periodKeys(now);
  const periodKey = period === 'day' ? keys.day : keys.week;
  const entry = { ...(counters[budgetKey] ?? {}) };
  const bucket = period === 'day' ? 'day' : 'week';
  const current = entry[bucket];
  const count =
    current?.periodKey === periodKey ? current.count + 1 : 1;
  entry[bucket] = { periodKey, count };
  return { ...counters, [budgetKey]: entry };
}

export function budgetLeft(
  counters: InstanceBudgetCounters,
  budgetKey: string,
  period: 'day' | 'week',
  limit: number,
  now = new Date(),
): number {
  if (limit <= 0) {
    return 0;
  }
  const keys = periodKeys(now);
  const periodKey = period === 'day' ? keys.day : keys.week;
  const bucket = period === 'day' ? 'day' : 'week';
  const current = counters[budgetKey]?.[bucket];
  const used =
    current?.periodKey === periodKey ? current.count : 0;
  return Math.max(0, limit - used);
}