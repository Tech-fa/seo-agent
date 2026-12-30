import { percentDrop } from '../evaluator/metrics';
import type { MeasurementThresholds } from '../evaluator/types';

/** Below this the clicks of the rest of the site say nothing about a trend. */
const MIN_REST_CLICKS = 30;
/** A drop has to be this many times larger than what chance alone does to a count. */
const CHANCE_FACTOR = 3;
const MAX_QUERIES = 3;

export type DeclineReason = 'clicks' | 'impressions' | 'position';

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

/** A count, how much it fell, and how much the rest of the site fell. */
export interface CountComparison extends Comparison {
  dropPercent: number;
  restDropPercent: number;
}

/** Average position on the queries of both periods, and the same for the rest of the site. */
export interface PositionComparison extends Comparison {
  worseBy: number;
  restWorseBy: number;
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
  clicks: CountComparison;
  impressions: CountComparison;
  /** Null when too few impressions are on queries of both periods. */
  position: PositionComparison | null;
  queries: QueryDecline[];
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

interface PageTotals extends QueryTotals {
  queries: Map<string, QueryTotals>;
  shared: Shared;
}

/** Queries of both periods. A query counts for the smaller of its two impressions. */
interface Shared {
  weight: number;
  before: number;
  now: number;
}

const noTotals = (): Totals => ({ clicks: 0, impressions: 0, positionSum: 0 });
const noQueryTotals = (): QueryTotals => ({ before: noTotals(), now: noTotals() });
const positionOf = ({ impressions, positionSum }: Totals): number | null =>
  impressions > 0 ? positionSum / impressions : null;
const round = (value: number): number => Math.round(value * 10) / 10;

function add(to: Totals, row: Totals): void {
  to.clicks += row.clicks;
  to.impressions += row.impressions;
  to.positionSum += row.positionSum;
}

function totalsByPage(before: PeriodRow[], now: PeriodRow[]): Map<string, PageTotals> {
  const pages = new Map<string, PageTotals>();
  const read = (rows: PeriodRow[], period: 'before' | 'now'): void => {
    for (const { page: url, query, clicks, impressions, position } of rows) {
      const row = { clicks, impressions, positionSum: position * impressions };
      const page = pages.get(url) ?? {
        ...noQueryTotals(),
        queries: new Map<string, QueryTotals>(),
        shared: { weight: 0, before: 0, now: 0 },
      };
      pages.set(url, page);
      const totals = page.queries.get(query) ?? noQueryTotals();
      page.queries.set(query, totals);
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
  return pages;
}

/** Whether a page lost more than the rest of the site, and more than chance explains. */
function compareCount(
  page: Comparison,
  rest: Comparison,
  minRest: number,
  maxDropPercent: number,
): CountComparison & { isDecline: boolean } {
  const dropPercent = percentDrop(page.before, page.now);
  // When the rest grew, a page that stayed the same did not lose anything.
  const restDropPercent =
    rest.before >= minRest ? Math.max(0, percentDrop(rest.before, rest.now)) : 0;
  const expected = page.before * (1 - restDropPercent / 100);
  return {
    ...page,
    dropPercent: round(dropPercent),
    restDropPercent: round(restDropPercent),
    isDecline:
      dropPercent - restDropPercent > maxDropPercent &&
      expected - page.now > CHANCE_FACTOR * Math.sqrt(expected + page.now),
  };
}

function comparePosition(
  page: Shared,
  rest: Shared,
  minImpressions: number,
): PositionComparison | null {
  if (page.weight === 0 || page.weight < minImpressions) {
    return null;
  }
  const restWorseBy =
    rest.weight > 0 && rest.weight >= minImpressions
      ? Math.max(0, (rest.now - rest.before) / rest.weight)
      : 0;
  return {
    before: page.before / page.weight,
    now: page.now / page.weight,
    worseBy: (page.now - page.before) / page.weight,
    restWorseBy,
  };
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

export function findDeclines(params: {
  before: PeriodRow[];
  now: PeriodRow[];
  thresholds: MeasurementThresholds;
  /** Pages with a change under observation. They are judged by the evaluator. */
  isObserved: (page: string) => boolean;
  /** Pages that changed in one of the periods, so they are no measure for others. */
  isChanged: (page: string) => boolean;
}): {
  /** The page that lost most clicks first. */
  declines: PageDecline[];
  checkedPages: number;
  observedPages: number;
  tooFewImpressions: number;
} {
  const { thresholds, isObserved, isChanged } = params;
  const minImpressions = thresholds.minImpressionsInWindow;
  const pages = totalsByPage(params.before, params.now);

  const site = { ...noQueryTotals(), shared: { weight: 0, before: 0, now: 0 } };
  const unchanged = new Set([...pages.keys()].filter((page) => !isChanged(page)));
  for (const page of unchanged) {
    const { before, now, shared } = pages.get(page)!;
    add(site.before, before);
    add(site.now, now);
    site.shared.weight += shared.weight;
    site.shared.before += shared.before;
    site.shared.now += shared.now;
  }

  const found: { decline: PageDecline; lostClicks: number; lostImpressions: number }[] = [];
  let checkedPages = 0;
  let observedPages = 0;
  let tooFewImpressions = 0;
  for (const [url, page] of pages) {
    if (isObserved(url)) {
      observedPages += 1;
      continue;
    }
    if (page.before.impressions < minImpressions) {
      tooFewImpressions += 1;
      continue;
    }
    checkedPages += 1;

    const own = unchanged.has(url) ? 1 : 0;
    const count = (metric: 'clicks' | 'impressions', minRest: number) =>
      compareCount(
        { before: page.before[metric], now: page.now[metric] },
        {
          before: site.before[metric] - own * page.before[metric],
          now: site.now[metric] - own * page.now[metric],
        },
        minRest,
        thresholds.clicksDropPercentBeyondControl,
      );
    const { isDecline: lostClicks, ...clicks } = count('clicks', MIN_REST_CLICKS);
    const { isDecline: lostImpressions, ...impressions } = count('impressions', minImpressions);
    const position = comparePosition(
      page.shared,
      {
        weight: site.shared.weight - own * page.shared.weight,
        before: site.shared.before - own * page.shared.before,
        now: site.shared.now - own * page.shared.now,
      },
      minImpressions,
    );
    const lostPosition =
      position !== null &&
      position.worseBy - position.restWorseBy > thresholds.positionWorsenBeyondControl;

    const reasons: DeclineReason[] = [
      ...(lostClicks ? (['clicks'] as const) : []),
      ...(lostImpressions ? (['impressions'] as const) : []),
      ...(lostPosition ? (['position'] as const) : []),
    ];
    if (reasons.length === 0) {
      continue;
    }
    found.push({
      lostClicks: clicks.before - clicks.now,
      lostImpressions: impressions.before - impressions.now,
      decline: {
        page: url,
        reasons,
        clicks,
        impressions,
        position: position && {
          before: round(position.before),
          now: round(position.now),
          worseBy: round(position.worseBy),
          restWorseBy: round(position.restWorseBy),
        },
        queries: queriesBehind(page, reasons[0]!),
      },
    });
  }

  return {
    declines: found
      .sort((a, b) => b.lostClicks - a.lostClicks || b.lostImpressions - a.lostImpressions)
      .map(({ decline }) => decline),
    checkedPages,
    observedPages,
    tooFewImpressions,
  };
}
