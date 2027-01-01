import type { AppearancePages, BreakdownRow, SearchMetrics } from './breakdowns';
import type { SeoRankingRow } from './types';

/** Below this many impressions a page or query says nothing yet. */
export const MIN_IMPRESSIONS_CLOSE_TO_TOP = 100;
export const MIN_IMPRESSIONS_PER_DEVICE = 200;
const MIN_CLICKS_FOR_TREND = 30;
const MAX_DESKTOP_POSITION = 20;
const MIN_EXPECTED_CLICKS_ELSEWHERE = 30;
const POSITIONS_WORSE = 3;
const CLICKS_SHARE_WORSE = 0.7;
const MIN_CLICKS_MISSED = 10;
/** Differences below three standard errors can be chance. */
const STANDARD_ERRORS = 3;

export interface Totals extends SearchMetrics {
  ctr: number;
}

function round(value: number, digits: number): number {
  return Number(value.toFixed(digits));
}

export function totals(rows: SearchMetrics[]): Totals {
  let clicks = 0;
  let impressions = 0;
  let weighted = 0;
  for (const row of rows) {
    clicks += row.clicks;
    impressions += row.impressions;
    weighted += row.position * row.impressions;
  }
  return {
    clicks,
    impressions,
    ctr: impressions > 0 ? round(clicks / impressions, 4) : 0,
    position: impressions > 0 ? round(weighted / impressions, 1) : 0,
  };
}

function groupBy<T>(rows: T[], keyOf: (row: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const key = keyOf(row);
    const group = groups.get(key);
    if (group) {
      group.push(row);
    } else {
      groups.set(key, [row]);
    }
  }
  return groups;
}

export function totalsBy<T extends SearchMetrics>(
  rows: T[],
  keyOf: (row: T) => string,
): (Totals & { key: string })[] {
  return [...groupBy(rows, keyOf)]
    .map(([key, group]) => ({ key, ...totals(group) }))
    .sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions);
}

export interface ClicksTrend {
  direction: 'up' | 'down' | 'no clear change';
  changePercent?: number;
}

/** A direction only when the difference is more than chance gives. */
export function clicksTrend(current: number, previous: number): ClicksTrend {
  const all = current + previous;
  if (
    all < MIN_CLICKS_FOR_TREND ||
    Math.abs(current - previous) < STANDARD_ERRORS * Math.sqrt(all)
  ) {
    return { direction: 'no clear change' };
  }
  return {
    direction: current > previous ? 'up' : 'down',
    ...(previous > 0 ? { changePercent: round(((current - previous) / previous) * 100, 0) } : {}),
  };
}

/** The median of sorted values after taking out one of them. */
function medianWithout(sorted: number[], value: number): number {
  const at = (i: number): number => (sorted[i]! < value ? sorted[i]! : sorted[i + 1]!);
  const last = sorted.length - 2;
  return (at(Math.floor(last / 2)) + at(Math.ceil(last / 2))) / 2;
}

/** Mobile clicks against those the page would have at its desktop click rate. */
function rateOf(page: { mobile: Totals; atDesktopRate: number }): number {
  return page.mobile.clicks / page.atDesktopRate;
}

export interface WeakMobilePage {
  page: string;
  mobilePosition: number;
  desktopPosition: number;
  mobileClicks: number;
  /**
   * The clicks if mobile and desktop differed here as they do on the rest of the
   * site. Null when the rest has too few clicks to tell.
   */
  expectedMobileClicks: number | null;
  reasons: ('position' | 'clicks')[];
}

/**
 * Pages whose mobile results are clearly behind their own desktop results, more
 * than is normal for the site. Most sites differ a little between the two.
 */
export function findWeakMobilePages(rows: BreakdownRow[]): { compared: number; weak: WeakMobilePage[] } {
  const pages = [...groupBy(rows, (row) => row.page ?? '')]
    .map(([page, group]) => {
      const mobile = totals(group.filter((row) => row.group === 'MOBILE'));
      const desktop = totals(group.filter((row) => row.group === 'DESKTOP'));
      return {
        page,
        mobile,
        desktop,
        gap: mobile.position - desktop.position,
        atDesktopRate: (mobile.impressions * desktop.clicks) / desktop.impressions,
      };
    })
    .filter(
      ({ mobile, desktop }) =>
        mobile.impressions >= MIN_IMPRESSIONS_PER_DEVICE &&
        desktop.impressions >= MIN_IMPRESSIONS_PER_DEVICE,
    );
  const sum = (valueOf: (page: (typeof pages)[number]) => number): number =>
    pages.reduce((all, page) => all + valueOf(page), 0);
  const impressions = sum(({ mobile }) => mobile.impressions);
  const weightedGap = sum(({ gap, mobile }) => gap * mobile.impressions);
  const atDesktopRate = sum((page) => page.atDesktopRate);
  const clicks = sum(({ mobile }) => mobile.clicks);
  const desktopClicks = sum(({ desktop }) => desktop.clicks);

  const gaps = pages.map(({ gap }) => gap).sort((a, b) => a - b);
  const rates = pages.filter(({ atDesktopRate: rate }) => rate > 0).map(rateOf).sort((a, b) => a - b);

  const weak: WeakMobilePage[] = [];
  for (const page of pages) {
    const { mobile, desktop } = page;
    // What is normal elsewhere, by impressions and for the middle page, so that
    // neither one large page nor many small ones decide. Being behind on mobile
    // must also show against the page's own desktop results.
    const gapElsewhere = Math.max(
      0,
      (weightedGap - page.gap * mobile.impressions) / (impressions - mobile.impressions),
      medianWithout(gaps, page.gap),
    );
    const elsewhere = atDesktopRate - page.atDesktopRate;
    const clicksElsewhere = clicks - mobile.clicks;
    const isKnown = page.atDesktopRate > 0 && elsewhere >= MIN_EXPECTED_CLICKS_ELSEWHERE;
    const rate = Math.min(1, clicksElsewhere / elsewhere, medianWithout(rates, rateOf(page)));
    const expected = isKnown ? page.atDesktopRate * rate : 0;
    const missed = expected - mobile.clicks;
    const spread = Math.sqrt(
      expected +
        expected ** 2 *
          (1 / desktop.clicks + 1 / clicksElsewhere + 1 / (desktopClicks - desktop.clicks)),
    );
    const reasons: WeakMobilePage['reasons'] = [];
    if (
      page.gap - gapElsewhere >= POSITIONS_WORSE &&
      desktop.position <= MAX_DESKTOP_POSITION
    ) {
      reasons.push('position');
    }
    if (
      missed >= MIN_CLICKS_MISSED &&
      missed >= STANDARD_ERRORS * spread &&
      mobile.clicks <= CLICKS_SHARE_WORSE * expected
    ) {
      reasons.push('clicks');
    }
    if (reasons.length > 0) {
      weak.push({
        page: page.page,
        mobilePosition: mobile.position,
        desktopPosition: desktop.position,
        mobileClicks: mobile.clicks,
        expectedMobileClicks: isKnown ? round(expected, 0) : null,
        reasons,
      });
    }
  }
  const missed = (page: WeakMobilePage): number => (page.expectedMobileClicks ?? page.mobileClicks) - page.mobileClicks;
  return { compared: pages.length, weak: weak.sort((a, b) => missed(b) - missed(a)) };
}

export interface CloseToTopQuery extends Totals {
  query: string;
  page: string;
  isBrand?: boolean;
}

/** Queries whose best page is at positions 4 to 10, most searched first. */
export function findQueriesCloseToTop(
  rows: SeoRankingRow[],
  isBrand: ((query: string) => boolean) | null,
): CloseToTopQuery[] {
  return [...groupBy(rows, (row) => row.query)]
    .flatMap(([query, group]) => {
      const [best] = [...groupBy(group, (row) => row.page)]
        .map(([page, own]) => ({ query, page, ...totals(own) }))
        .filter((entry) => entry.impressions >= MIN_IMPRESSIONS_CLOSE_TO_TOP)
        .sort((a, b) => a.position - b.position);
      return best && best.position >= 4 && best.position <= 10
        ? [isBrand ? { ...best, isBrand: isBrand(query) } : best]
        : [];
    })
    .sort((a, b) => b.impressions - a.impressions);
}

export function appearanceReport(
  current: BreakdownRow[],
  previous: BreakdownRow[],
  pagesByType: AppearancePages[],
): { type: string; clicks: number; impressions: number; previousClicks: number; previousImpressions: number; pages: string[] }[] {
  const before = new Map(totalsBy(previous, (row) => row.group ?? '').map((row) => [row.key, row]));
  const pages = new Map(pagesByType.map((entry) => [entry.type, entry.pages]));
  const now = totalsBy(current, (row) => row.group ?? '');
  const gone = [...before.values()].filter(({ key }) => !now.some((row) => row.key === key));
  return [...now, ...gone.map((row) => ({ ...row, clicks: 0, impressions: 0 }))].map((row) => ({
    type: row.key,
    clicks: row.clicks,
    impressions: row.impressions,
    previousClicks: before.get(row.key)?.clicks ?? 0,
    previousImpressions: before.get(row.key)?.impressions ?? 0,
    pages: (pages.get(row.key) ?? []).map(({ page }) => page),
  }));
}
