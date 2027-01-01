import type { IBrowserService, PackToolDefinition, PackToolContext } from '../../../core/sdk';
import { runSeoCrawl } from './crawler';
import { refreshLeadTracking } from '../lead-tracking/store';
import { leadTrackingFindingLast } from '../lead-tracking/tools';
import { resolveHost } from './resolve-host';
import type { CrawlDeps, FetchResponse, SeoFindingDocument } from './types';
import { SEO_CRAWL_USER_AGENT } from './types';
import {
  loadCurrentCrawlId,
  loadPreviousFindings,
  persistCrawlResult,
  SEO_FINDINGS_COLLECTION,
} from './persist';

export function createCrawlDepsFromContext(ctx: PackToolContext): CrawlDeps {
  const fetch: CrawlDeps['fetch'] = async (url: string): Promise<FetchResponse> => {
    const res = await globalThis.fetch(url, {
      headers: { 'User-Agent': SEO_CRAWL_USER_AGENT },
      redirect: 'manual',
    });

    const redirectChain: string[] = [url];
    let current = res;
    let currentUrl = url;
    const headers: Record<string, string> = {};
    current.headers.forEach((v, k) => {
      headers[k] = v;
    });

    let hops = 0;
    while (current.status >= 300 && current.status < 400 && hops < 10) {
      const loc = current.headers.get('location');
      if (!loc) {
        break;
      }
      const nextUrl = new URL(loc, currentUrl).href;
      redirectChain.push(nextUrl);
      hops += 1;
      currentUrl = nextUrl;
      current = await globalThis.fetch(nextUrl, {
        headers: { 'User-Agent': SEO_CRAWL_USER_AGENT },
        redirect: 'manual',
      });
      current.headers.forEach((v, k) => {
        headers[k] = v;
      });
    }

    const body = await current.text();
    return {
      url,
      finalUrl: currentUrl,
      status: current.status,
      headers,
      body,
      redirectChain,
    };
  };

  const browser: IBrowserService | undefined = ctx.services?.browser;
  const renderInChrome = browser
    ? async (url: string): Promise<string> => {
        await browser.open(ctx.workspaceId, url, ctx.instanceId);
        const snap = await browser.read(ctx.workspaceId);
        return snap.html;
      }
    : undefined;

  return { fetch, renderInChrome, resolveHost };
}

function readDomain(ctx: PackToolContext): string {
  const domain = ctx.profile?.domain?.value;
  if (!domain || typeof domain !== 'string') {
    throw new Error('profile_domain_missing');
  }
  return domain;
}

function readAcceptedHostsSetting(ctx: PackToolContext): unknown {
  const settings = ctx.store.get('instances', ctx.instanceId)?.settings;
  return (settings as { acceptedHosts?: unknown } | undefined)?.acceptedHosts;
}

const MAX_PROBLEMS_SHOWN = 8;

/** One line per open problem with the site's domain, worst first, for the owner. */
function summarizeDomainProblems(findings: SeoFindingDocument[]): string[] {
  const lines = findings
    .filter(
      ({ category, state }) =>
        state === 'open' && (category === 'wrong-domain' || category === 'www-redirect'),
    )
    .sort((a, b) => rank(a) - rank(b))
    .map(({ severity, evidence }) => `${severity}: ${String(evidence.summary)}`);
  const more = lines.length - MAX_PROBLEMS_SHOWN;
  return more > 0 ? [...lines.slice(0, MAX_PROBLEMS_SHOWN), `and ${more} more`] : lines;
}

const SEVERITIES = ['high', 'medium', 'low'];

function rank(finding: object): number {
  return SEVERITIES.indexOf(String((finding as { severity?: unknown }).severity));
}

export const seoCrawlTools: PackToolDefinition[] = [
  {
    name: 'crawl_run',
    description: 'Run a technical SEO crawl of the profile domain.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    handler: async (ctx) => {
      const domain = readDomain(ctx);
      const previousCrawlId = loadCurrentCrawlId(ctx.store);
      const previousFindings = loadPreviousFindings(ctx.store);
      const deps = createCrawlDepsFromContext(ctx);
      const result = await runSeoCrawl({
        domain,
        deps,
        previousCrawlId,
        previousFindings,
        acceptedHosts: readAcceptedHostsSetting(ctx),
      });
      persistCrawlResult(ctx.store, result);
      const leadTracking = refreshLeadTracking(ctx.store, {
        workspaceId: ctx.workspaceId,
        instanceId: ctx.instanceId,
      });
      return {
        crawlId: result.crawl.id,
        urlCount: result.crawl.urlCount,
        newFindings: result.diff.newFindings.length,
        resolvedFindings: result.diff.resolvedFindings.length,
        leadTracking: leadTracking.message,
        domainProblems: summarizeDomainProblems(result.findings),
      };
    },
  },
  {
    name: 'crawl_diff',
    description: 'Summarize new and resolved findings from the latest crawl diff.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    readOnly: true,
    handler: async (ctx) => {
      const findings = ctx.store.find(SEO_FINDINGS_COLLECTION, { limit: 5000 });
      const open = findings.filter((f) => (f as { state?: string }).state === 'open');
      const fixed = findings.filter((f) => (f as { state?: string }).state === 'fixed');
      return { open: open.length, resolved: fixed.length, findings: leadTrackingFindingLast(open).slice(0, 50) };
    },
  },
  {
    name: 'findings_list',
    description: 'List technical SEO findings for this instance.',
    inputSchema: {
      type: 'object',
      properties: {
        state: { type: 'string', enum: ['open', 'fixed', 'accepted'] },
        category: { type: 'string' },
      },
      additionalProperties: false,
    },
    readOnly: true,
    shareable: true,
    handler: async (ctx, input) => {
      const filters = [];
      const state = (input as { state?: string }).state;
      const category = (input as { category?: string }).category;
      if (state) {
        filters.push({ path: 'state', op: 'eq' as const, value: state });
      }
      if (category) {
        filters.push({ path: 'category', op: 'eq' as const, value: category });
      }
      const rows = ctx.store.find(SEO_FINDINGS_COLLECTION, {
        filters,
        limit: 5000,
      });
      // Worst first: the agent sees only the start of a long answer.
      rows.sort((a, b) => rank(a) - rank(b));
      return { findings: leadTrackingFindingLast(rows.slice(0, 500)) };
    },
  },
];