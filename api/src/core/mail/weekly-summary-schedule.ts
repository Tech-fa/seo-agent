import { BadRequestException } from '@nestjs/common';
import { periodKeys } from '../instances/budget';
import { PLATFORM_CONFIG_COLLECTION } from '../loop/loop.types';
import type { IStoreService } from '../store/store.service.interface';
import {
  patchPlatformMailSettings,
  readPlatformMailSettings,
  type PlatformMailSettings,
} from './platform-mail-settings';

const STATE_ID = 'weekly_summary';
const DAY_MS = 24 * 60 * 60 * 1000;

export interface WeeklySummaryState {
  /** When the schedule was last changed; times before it are not made up for. */
  scheduleSetAt?: string;
  /** ISO week of the last email that was sent, or that may have been. */
  lastWeek?: string;
  /** Where the period of the next email starts. */
  coveredUntil?: string;
}

export function readWeeklySummaryState(store: IStoreService): WeeklySummaryState {
  return (store.get(PLATFORM_CONFIG_COLLECTION, STATE_ID) ?? {}) as WeeklySummaryState;
}

export function writeWeeklySummaryState(
  store: IStoreService,
  state: WeeklySummaryState,
): void {
  store.put(PLATFORM_CONFIG_COLLECTION, { ...state, id: STATE_ID });
}

function assertValidSchedule(patch: Partial<PlatformMailSettings>): void {
  const { weeklySummaryEnabled, weeklySummaryDay, weeklySummaryTime } = patch;
  if (weeklySummaryEnabled !== undefined && typeof weeklySummaryEnabled !== 'boolean') {
    throw new BadRequestException('weeklySummaryEnabled must be true or false');
  }
  if (weeklySummaryDay !== undefined && ![0, 1, 2, 3, 4, 5, 6].includes(weeklySummaryDay)) {
    throw new BadRequestException('weeklySummaryDay must be 0 (Sunday) to 6 (Saturday)');
  }
  if (
    weeklySummaryTime !== undefined &&
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(weeklySummaryTime)
  ) {
    throw new BadRequestException('weeklySummaryTime must be a time such as 08:00');
  }
}

export function saveMailSettings(
  store: IStoreService,
  patch: Partial<PlatformMailSettings>,
  now: Date,
): PlatformMailSettings {
  assertValidSchedule(patch);
  const before = readPlatformMailSettings(store);
  const after = patchPlatformMailSettings(store, {
    ...patch,
    // The settings page sends back all it read, and the account can have changed since.
    connectedGoogleEmail: before.connectedGoogleEmail,
  });
  if (
    before.weeklySummaryEnabled !== after.weeklySummaryEnabled ||
    before.weeklySummaryDay !== after.weeklySummaryDay ||
    before.weeklySummaryTime !== after.weeklySummaryTime
  ) {
    const state = readWeeklySummaryState(store);
    if (!before.weeklySummaryEnabled) {
      // The first email covers the week before, not all the time that it was off.
      const weekAgo = new Date(now.getTime() - 7 * DAY_MS).toISOString();
      state.coveredUntil = [weekAgo, state.coveredUntil ?? ''].sort()[1];
    }
    writeWeeklySummaryState(store, { ...state, scheduleSetAt: now.toISOString() });
  }
  return after;
}

function lastScheduledTime(settings: PlatformMailSettings, now: Date): Date {
  const [hours, minutes] = settings.weeklySummaryTime.split(':').map(Number);
  const time = new Date(now);
  time.setDate(now.getDate() - ((now.getDay() - settings.weeklySummaryDay + 7) % 7));
  time.setHours(hours, minutes, 0, 0);
  if (time > now) {
    time.setDate(time.getDate() - 7);
  }
  return time;
}

/** The ISO week whose email is still to be sent, or null. Several missed weeks give one email. */
export function dueWeek(store: IStoreService, now: Date): string | null {
  const settings = readPlatformMailSettings(store);
  const { scheduleSetAt, lastWeek = '' } = readWeeklySummaryState(store);
  if (!settings.weeklySummaryEnabled || !scheduleSetAt) {
    return null;
  }
  const time = lastScheduledTime(settings, now);
  const { week } = periodKeys(time);
  return time > new Date(scheduleSetAt) && week > lastWeek ? week : null;
}
