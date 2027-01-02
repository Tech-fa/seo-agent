import type { PackSummaryContext } from '../../../core/sdk';
import { getJobError } from '../search-console/agent-jobs';
import { SEO_INDEX_COVERAGE_COLLECTION, SEO_INDEX_FOLLOWUPS_COLLECTION } from './types';

export async function summarizeIndexCoverage(
  ctx: PackSummaryContext,
): Promise<string> {
  const report = ctx.store.find(SEO_INDEX_COVERAGE_COLLECTION, {
    instanceId: ctx.instanceId,
    sort: [{ path: 'generatedAt', direction: 'desc' }],
    limit: 1,
  })[0] as
    | {
        sitemapNotIndexed?: unknown[];
        indexedNotInSitemap?: unknown[];
        orphans?: unknown[];
        soft404s?: unknown[];
        parameterDuplicates?: unknown[];
        generatedAt?: string;
      }
    | undefined;

  const followups = ctx.store.find(SEO_INDEX_FOLLOWUPS_COLLECTION, {
    instanceId: ctx.instanceId,
    limit: 200,
  });
  const pending = followups.filter((row) => !row.completedAt).length;

  const error = getJobError(ctx.store, ctx.instanceId, 'index-followups');
  const changedPagesError = getJobError(ctx.store, ctx.instanceId, 'changed-page-inspections');
  const problem =
    (error ? ` The last daily follow-up failed: ${error}` : '') +
    (changedPagesError ? ` The last daily inspection of changed pages failed: ${changedPagesError}` : '');

  if (!report) {
    return `Index coverage: no report yet. Run compare_sitemap_index.${problem}`;
  }

  const notIdx = report.sitemapNotIndexed?.length ?? 0;
  const missingMap = report.indexedNotInSitemap?.length ?? 0;
  const orphans = report.orphans?.length ?? 0;
  const soft = report.soft404s?.length ?? 0;
  const dupes = report.parameterDuplicates?.length ?? 0;
  const when = report.generatedAt?.slice(0, 10) ?? 'unknown';

  return (
    `Index coverage (${when}): ${notIdx} in sitemap not indexed, ` +
    `${missingMap} indexed missing from sitemap, ${orphans} orphans, ` +
    `${soft} soft 404s, ${dupes} parameter-duplicate groups; ` +
    `${pending} indexing follow-ups pending.${problem}`
  );
}