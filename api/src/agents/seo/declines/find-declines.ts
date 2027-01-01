import { percentDrop } from '../evaluator/metrics';
import type { MeasurementThresholds } from '../evaluator/types';
import { median } from '../onpage/position-bands';

/** Below this the clicks of a page, or of a few pages together, show no trend. */
const MIN_CLICKS = 30;
/** From this many pages on, their median is the measure. Below it, the sum of the others. */
const MIN_PAGES_FOR_MEDIAN = 5;
/** A drop has to be this many times larger than what chance alone does to a count. */
const CHANCE_FACTOR = 3;
/** And this many times larger than the usual difference between pages of the site. */
const USUAL_FACTOR = 2;
/** Higher for a position, which has no test for chance. */
const USUAL_POSITION_FACTOR = 3;
/** Turns a median deviation into a standard deviation. */
const MEDIAN_TO_DEVIATION = 1.4826;
/** Impressions vary more than clicks, and losing them costs less. */
const IMPRESSIONS_FACTOR = 2;
/** After two pages of results a position hardly brings clicks. */
const LAST_USEFUL_POSITION = 20;
/** Share of a loss that other pages won on the same queries. */
const MOVED_SHARE = 0.5;
const MAX_QUERIES = 3;

type Metric = 'clicks' | 'impressions';
export type DeclineReason = Metric | 'position';

export interface PeriodRow {
  page: string;
  query: string;
  clicks: number;
  impressions: number;
  position: number;
}

export interface Comparison {
  before: number;
  now: number;
}

export interface CountComparison extends Comparison {
  dropPercent: number;
}

/** Average position on the queries of both periods. */
export interface PositionComparison extends Comparison {
  worseBy: number;
}

export interface QueryDecline {
  query: string;
  clicks: Comparison;
  impressions: Comparison;
  /** Null for a period in which the query did not show the page. */
  position: { before: number | null; now: number | null };
}

export interface PageDecline {
  page: string;
  reasons: DeclineReason[];
  clicks: CountComparison & { restDropPercent: number };
  impressions: CountComparison & { restDropPercent: number };
  /** Null when too few impressions are on queries of both periods. */
  position: (PositionComparison & { restWorseBy: number }) | null;
  queries: QueryDecline[];
}

export interface Declines {
  /** All pages together, so a drop of the whole site is never hidden. */
  site: Record<Metric, CountComparison>;
  /** The page that lost most clicks first. */
  declines: PageDecline[];
  /** Pages whose searches went to another page of the site, so the site did not lose them. */
  moved: { page: string; to: string }[];
  checkedPages: number;
  recentlyChangedPages: number;
  tooFewImpressions: number;
}

interface Totals {
  clicks: number;
  impressions: number;
  /** Position times impressions. */
  positionSum: number;
}

interface QueryTotals {
  before: Totals;
  now: Totals;
}

/** Queries of both periods. A query counts for the smaller of its two impressions. */
interface Shared {
  weight: number;
  before: number;
  now: number;
}

interface PageTotals extends QueryTotals {
  key: string;
  address: string;
  queries: Map<string, QueryTotals>;
  shared: Shared;
}

/** How pages without a change did. */
interface Trend {
  /** Zero when they became better: a page that stayed the same lost nothing. */
  worseBy: number;
  /** How much a page usually differs from the others, without what chance does. */
  usual: number;
}

type TrendOf = (page: PageTotals) => Trend;

const noTotals = (): Totals => ({ clicks: 0, impressions: 0, positionSum: 0 });
const noQueryTotals = (): QueryTotals => ({ before: noTotals(), now: noTotals() });
const positionOf = ({ impressions, positionSum }: Totals): number | null =>
  impressions > 0 ? positionSum / impressions : null;
const positionWorseBy = ({ weight, before, now }: Shared): number =>
  weight > 0 ? (now - before) / weight : 0;
const round = (value: number): number => Math.round(value * 10) / 10;

function add(to: Totals, row: Totals): void {
  to.clicks += row.clicks;
  to.impressions += row.impressions;
  to.positionSum += row.positionSum;
}

function sumOf(pages: PageTotals[], metric: Metric): Comparison {
  return {
    before: pages.reduce((sum, page) => sum + page.before[metric], 0),
    now: pages.reduce((sum, page) => sum + page.now[metric], 0),
  };
}

function compare({ before, now }: Comparison): CountComparison {
  return { before, now, dropPercent: round(percentDrop(before, now)) };
}

/** One key for the spellings of an address. Google can report /a, /a/ and /a#part. */
export function pageKey(address: string): string {
  try {
    const { origin, pathname, search } = new URL(address);
    return `${origin}${pathname.replace(/\/$/, '')}${search}`;
  } catch {
    return address;
  }
}

function totalsByPage(before: PeriodRow[], now: PeriodRow[]): PageTotals[] {
  const pages = new Map<string, PageTotals>();
  const spellings = new Map<string, PageTotals>();
  const read = (rows: PeriodRow[], period: 'before' | 'now'): void => {
    for (const { page: spelling, query, clicks, impressions, position } of rows) {
      let page = spellings.get(spelling);
      if (!page) {
        const key = pageKey(spelling);
        page = pages.get(key) ?? {
          ...noQueryTotals(),
          key,
          address: '',
          queries: new Map<string, QueryTotals>(),
          shared: { weight: 0, before: 0, now: 0 },
        };
        pages.set(key, page);
        spellings.set(spelling, page);
      }
      // The newest spelling is the one that works.
      page.address = spelling.replace(/#.*/, '');
      const totals = page.queries.get(query) ?? noQueryTotals();
      page.queries.set(query, totals);
      const row = { clicks, impressions, positionSum: position * impressions };
      add(page[period], row);
      add(totals[period], row);
    }
  };
  read(before, 'before');
  read(now, 'now');
  for (const { queries, shared } of pages.values()) {
    for (const query of queries.values()) {
      const weight = Math.min(query.before.impressions, query.now.impressions);
      shared.weight += weight;
      shared.before += weight * (positionOf(query.before) ?? 0);
      shared.now += weight * (positionOf(query.now) ?? 0);
    }
  }
  return [...pages.values()];
}

/**
 * With enough pages, the page in the middle. One large page, or several that
 * fall together, do not move it as they move a sum.
 */
function trendFor(
  pages: PageTotals[],
  valueOf: (page: PageTotals) => number | null,
  sum: (others: PageTotals[]) => number,
  chanceOf: (page: PageTotals) => number = () => 0,
): TrendOf {
  const measured = pages.filter((page) => valueOf(page) !== null);
  const values = measured.map((page) => valueOf(page)!);
  if (values.length < MIN_PAGES_FOR_MEDIAN) {
    const rest = new Map<PageTotals | null, Trend>();
    return (page) => {
      const own = pages.includes(page) ? page : null;
      const trend = rest.get(own) ?? {
        worseBy: Math.max(0, sum(pages.filter((other) => other !== own))),
        usual: 0,
      };
      rest.set(own, trend);
      return trend;
    };
  }
  const middle = median(values);
  const deviation = MEDIAN_TO_DEVIATION * median(values.map((value) => Math.abs(value - middle)));
  const chance = median(measured.map(chanceOf));
  const trend = {
    worseBy: Math.max(0, middle),
    usual: Math.sqrt(Math.max(0, deviation ** 2 - chance ** 2)),
  };
  return () => trend;
}

function countTrend(pages: PageTotals[], metric: Metric, minimum: number) {
  const drop = (totals: Comparison): number | null =>
    totals.before >= minimum ? percentDrop(totals.before, totals.now) : null;
  return trendFor(
    pages,
    (page) => drop({ before: page.before[metric], now: page.now[metric] }),
    (others) => drop(sumOf(others, metric)) ?? 0,
    (page) => (100 * Math.sqrt(page.before[metric] + page.now[metric])) / page.before[metric],
  );
}

function positionTrend(pages: PageTotals[], minimum: number) {
  const change = (shared: Shared): number | null =>
    shared.weight >= minimum ? positionWorseBy(shared) : null;
  return trendFor(
    pages,
    (page) => change(page.shared),
    (others) => {
      const all = { weight: 0, before: 0, now: 0 };
      for (const { shared } of others) {
        all.weight += shared.weight;
        all.before += shared.before;
        all.now += shared.now;
      }
      return change(all) ?? 0;
    },
  );
}

/** Whether two counts differ by more than chance does. */
function exceedsChance(higher: number, lower: number): boolean {
  return higher - lower > CHANCE_FACTOR * Math.sqrt(higher + lower);
}

/** Whether a page lost more than the others, than pages usually do, and than chance explains. */
function isLoss({ before, now }: Comparison, trend: Trend, maxDropPercent: number): boolean {
  const expected = before * (1 - trend.worseBy / 100);
  return (
    percentDrop(before, now) - trend.worseBy >
      Math.max(maxDropPercent, USUAL_FACTOR * trend.usual) &&
    exceedsChance(expected, now)
  );
}

/** The queries that lost most of what the page lost first. */
function queriesBehind(page: PageTotals, reason: DeclineReason): QueryDecline[] {
  const loss = ({ before, now }: QueryTotals): number =>
    reason === 'position'
      ? Math.min(before.impressions, now.impressions) *
        ((positionOf(now) ?? 0) - (positionOf(before) ?? 0))
      : before[reason] - now[reason];
  return [...page.queries]
    .map(([query, totals]) => ({ query, totals, loss: loss(totals) }))
    .filter((entry) => entry.loss > 0)
    .sort((a, b) => b.loss - a.loss || a.query.localeCompare(b.query))
    .slice(0, MAX_QUERIES)
    .map(({ query, totals: { before, now } }) => {
      const position = { before: positionOf(before), now: positionOf(now) };
      return {
        query,
        clicks: { before: before.clicks, now: now.clicks },
        impressions: { before: before.impressions, now: now.impressions },
        position: {
          before: position.before === null ? null : round(position.before),
          now: position.now === null ? null : round(position.now),
        },
      };
    });
}

/** The page that won most of what this page lost on the same queries, if others won enough of it. */
function movedTo(
  page: PageTotals,
  metric: Metric,
  pagesOfQuery: Map<string, PageTotals[]>,
): string | null {
  const won = new Map<PageTotals, number>();
  let total = 0;
  for (const [query, { before, now }] of page.queries) {
    let left = before[metric] - now[metric];
    for (const other of pagesOfQuery.get(query) ?? []) {
      const theirs = other.queries.get(query)!;
      const gain = Math.min(left, theirs.now[metric] - theirs.before[metric]);
      if (gain > 0) {
        won.set(other, (won.get(other) ?? 0) + gain);
        total += gain;
        left -= gain;
      }
    }
  }
  const winner = [...won].sort((a, b) => b[1] - a[1])[0];
  const lost = page.before[metric] - page.now[metric];
  return winner && total >= MOVED_SHARE * lost ? winner[0].address : null;
}

/** What a page lost, measured by how the others did. */
function reasonsOf(
  page: PageTotals,
  thresholds: MeasurementThresholds,
  trends: Record<DeclineReason, TrendOf>,
): DeclineReason[] {
  const count = (metric: Metric): Comparison => ({
    before: page.before[metric],
    now: page.now[metric],
  });
  const maxDrop = thresholds.clicksDropPercentBeyondControl;
  const reasons: DeclineReason[] = [];
  if (isLoss(count('clicks'), trends.clicks(page), maxDrop)) {
    reasons.push('clicks');
  }
  // A page that brings more visitors has no problem to solve. One click more says nothing.
  if (exceedsChance(page.now.clicks, page.before.clicks)) {
    return reasons;
  }
  if (isLoss(count('impressions'), trends.impressions(page), IMPRESSIONS_FACTOR * maxDrop)) {
    reasons.push('impressions');
  }
  const { shared } = page;
  const trend = trends.position(page);
  if (
    shared.weight >= Math.max(1, thresholds.minImpressionsInWindow) &&
    shared.before / shared.weight <= LAST_USEFUL_POSITION &&
    positionWorseBy(shared) - trend.worseBy >
      Math.max(thresholds.positionWorsenBeyondControl, USUAL_POSITION_FACTOR * trend.usual)
  ) {
    reasons.push('position');
  }
  return reasons;
}

export function findDeclines(params: {
  before: PeriodRow[];
  now: PeriodRow[];
  thresholds: MeasurementThresholds;
  /** Keys of pages to leave out: with a change under observation, or in the last period. */
  recentlyChanged: ReadonlySet<string>;
  /** Keys of pages that changed at any time since the start, so they are no measure for others. */
  changed: ReadonlySet<string>;
}): Declines {
  const { thresholds, recentlyChanged, changed } = params;
  const minImpressions = thresholds.minImpressionsInWindow;
  const pages = totalsByPage(params.before, params.now);

  const candidates = pages.filter(({ key }) => !recentlyChanged.has(key));
  const checked = candidates.filter((page) => page.before.impressions >= minImpressions);

  // First the moves: a page that moved lost everything, so it is no measure for others.
  const none: TrendOf = () => ({ worseBy: 0, usual: 0 });
  const fell = checked
    .map((page) => ({
      page,
      reasons: reasonsOf(page, thresholds, { clicks: none, impressions: none, position: none }),
    }))
    .filter(({ reasons }) => reasons.length > 0);
  const pagesOfQuery = new Map<string, PageTotals[]>();
  for (const { page } of fell) {
    for (const query of page.queries.keys()) {
      pagesOfQuery.set(query, []);
    }
  }
  for (const page of fell.length > 0 ? pages : []) {
    for (const query of page.queries.keys()) {
      pagesOfQuery.get(query)?.push(page);
    }
  }
  const moved = new Map<PageTotals, string>();
  for (const { page, reasons } of fell) {
    const metric = reasons.find((reason) => reason !== 'position');
    // A page that only fell in position kept its searches.
    const to = metric ? movedTo(page, metric, pagesOfQuery) : null;
    if (to !== null) {
      moved.set(page, to);
    }
  }

  const measure = pages.filter((page) => !changed.has(page.key) && !moved.has(page));
  const minShown = Math.max(1, minImpressions);
  const trends = {
    clicks: countTrend(measure, 'clicks', MIN_CLICKS),
    impressions: countTrend(measure, 'impressions', minShown),
    position: positionTrend(measure, minShown),
  };
  const found = fell
    .filter(({ page }) => !moved.has(page))
    .map(({ page }) => ({ page, reasons: reasonsOf(page, thresholds, trends) }))
    .filter(({ reasons }) => reasons.length > 0);
  const lost = ({ page }: { page: PageTotals }, metric: Metric): number =>
    page.before[metric] - page.now[metric];
  found.sort(
    (a, b) => lost(b, 'clicks') - lost(a, 'clicks') || lost(b, 'impressions') - lost(a, 'impressions'),
  );

  const declines = found.map(({ page, reasons }): PageDecline => {
    const { shared } = page;
    return {
      page: page.address,
      reasons,
      clicks: {
        ...compare({ before: page.before.clicks, now: page.now.clicks }),
        restDropPercent: round(trends.clicks(page).worseBy),
      },
      impressions: {
        ...compare({ before: page.before.impressions, now: page.now.impressions }),
        restDropPercent: round(trends.impressions(page).worseBy),
      },
      position:
        shared.weight >= minShown
          ? {
              before: round(shared.before / shared.weight),
              now: round(shared.now / shared.weight),
              worseBy: round(positionWorseBy(shared)),
              restWorseBy: round(trends.position(page).worseBy),
            }
          : null,
      queries: queriesBehind(page, reasons[0]!),
    };
  });

  return {
    site: {
      clicks: compare(sumOf(pages, 'clicks')),
      impressions: compare(sumOf(pages, 'impressions')),
    },
    declines,
    moved: [...moved]
      .sort(([a], [b]) => b.before.clicks - a.before.clicks)
      .map(([page, to]) => ({ page: page.address, to })),
    checkedPages: checked.length,
    recentlyChangedPages: pages.length - candidates.length,
    tooFewImpressions: candidates.length - checked.length,
  };
}
