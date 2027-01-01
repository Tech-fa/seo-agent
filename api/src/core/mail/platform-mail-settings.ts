import type { IStoreService } from '../store/store.service.interface';
import {
  PLATFORM_CONFIG_COLLECTION,
  PLATFORM_CONFIG_ID,
} from '../loop/loop.types';

export const DEFAULT_MAIL_OPT_OUT_LINE =
  'Reply "no thanks" and I will not write again.';

export interface PlatformMailSettings {
  alertEmail?: string;
  connectedGoogleEmail?: string;
  mailSenderName: string;
  mailOptOutLine: string;
  weeklySummaryEnabled: boolean;
  /** 0 is Sunday, as in `Date.getDay()`. */
  weeklySummaryDay: number;
  /** Local time, HH:MM. */
  weeklySummaryTime: string;
}

export function readPlatformMailSettings(
  store: IStoreService,
): PlatformMailSettings {
  const doc = store.get(PLATFORM_CONFIG_COLLECTION, PLATFORM_CONFIG_ID);
  return {
    alertEmail:
      typeof doc?.alertEmail === 'string' ? doc.alertEmail : undefined,
    connectedGoogleEmail:
      typeof doc?.connectedGoogleEmail === 'string'
        ? doc.connectedGoogleEmail
        : undefined,
    mailSenderName:
      typeof doc?.mailSenderName === 'string' && doc.mailSenderName.length > 0
        ? doc.mailSenderName
        : '',
    mailOptOutLine:
      typeof doc?.mailOptOutLine === 'string' && doc.mailOptOutLine.length > 0
        ? doc.mailOptOutLine
        : DEFAULT_MAIL_OPT_OUT_LINE,
    weeklySummaryEnabled: doc?.weeklySummaryEnabled === true,
    weeklySummaryDay:
      typeof doc?.weeklySummaryDay === 'number' ? doc.weeklySummaryDay : 1,
    weeklySummaryTime:
      typeof doc?.weeklySummaryTime === 'string'
        ? doc.weeklySummaryTime
        : '08:00',
  };
}

export function patchPlatformMailSettings(
  store: IStoreService,
  patch: Partial<PlatformMailSettings>,
): PlatformMailSettings {
  const current = store.get(PLATFORM_CONFIG_COLLECTION, PLATFORM_CONFIG_ID);
  const next = {
    id: PLATFORM_CONFIG_ID,
    ...(current ?? {}),
    ...patch,
  };
  store.put(PLATFORM_CONFIG_COLLECTION, next);
  return readPlatformMailSettings(store);
}