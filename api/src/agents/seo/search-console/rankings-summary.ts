import type { PackSummaryContext } from '../../../core/sdk';
import { getJobError } from './agent-jobs';
import { isInPeriod, lastDayWithFigures, periodsUntil, type Period } from './periods';
import { computeSeoHeadline } from '../headline';
import {
  findPageRows,
  findQueryRows,
  hiddenShare,
  totalsSource,
} from './totals';

interface RankingDoc {
  page?: string;
  date?: string;
  clicks?: number;
}

function clicksByPage(
  rows: RankingDoc[],
  period: Period,
): Map<string, number> {
  const map = new Map<string, number>();
  for (const row of rows) {
    if (!row.page || !row.date || typeof row.clicks !== 'number') {
      continue;
    }
    if (!isInPeriod(row.date, period)) {
      continue;
    }
    map.set(row.page, (map.get(row.page) ?? 0) + row.clicks);
  }
  return map;
}

export async function summarizeSearchConsoleRankings(
  ctx: PackSummaryContext,
): Promise<string> {
  const error = getJobError(ctx.store, ctx.instanceId, 'search-console-pull');
  const failure = error ? [`The last daily pull failed: ${error}`] : [];
  const lastDay = lastDayWithFigures(ctx.store, ctx.instanceId);
  if (!lastDay) {
    return ['No Search Console data has been pulled yet.', ...failure].join('\n');
  }
  const periods = periodsUntil(lastDay);
  const range = { start: periods.previous.startDate, end: lastDay };
  const source = totalsSource(ctx.store, ctx.instanceId, range.start);
  const docs = findPageRows(ctx.store, ctx.instanceId, range, source) as RankingDoc[];

  const current = clicksByPage(docs, periods.current);
  const previous = clicksByPage(docs, periods.previous);

  const topPages = [...current.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([page, clicks]) => `${page} (${clicks} clicks)`);

  const movers = [...current.entries()]
    .map(([page, clicks]) => {
      const prev = previous.get(page) ?? 0;
      return { page, delta: clicks - prev, clicks };
    })
    .filter((row) => row.delta !== 0)
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
    .slice(0, 3)
    .map(
      (row) =>
        `${row.page} (${row.delta >= 0 ? '+' : ''}${row.delta} clicks vs prior 28d)`,
    );

  const clicks = computeSeoHeadline(ctx.store, ctx.instanceId).value;
  const named = clicksByPage(
    findQueryRows(ctx.store, ctx.instanceId, range) as RankingDoc[],
    periods.current,
  );
  const visibleClicks = [...named.values()].reduce((sum, value) => sum + value, 0);
  const hidden =
    source === 'totals'
      ? `Clicks (28d): ${clicks}. Google does not name the query for ${Math.round(hiddenShare(clicks, visibleClicks) * 100)}% of them.`
      : 'These figures are too low: they leave out the queries Google does not name. The next pull adds full totals.';

  const freshness = `Data through ${lastDay} (~2–3 day Search Console lag).`;

  return [
    ...(docs.length > 0 ? [hidden] : []),
    `Top pages (28d): ${topPages.length > 0 ? topPages.join('; ') : 'none yet'}`,
    movers.length > 0 ? `Movers: ${movers.join('; ')}` : 'Movers: none yet',
    freshness,
    ...failure,
  ].join('\n');
}