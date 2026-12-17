import { createHash } from 'node:crypto';
import type { PackJobContext, PackToolContext } from '../../../core/sdk';
import { collectSitemapUrls } from '../crawl/sitemap';
import { createGoogleSearchConsoleClient } from '../search-console/pull';
import { shouldSubmitSitemap } from './sitemap-staleness';
import { SEO_SITEMAP_TRACKING_COLLECTION } from './types';

export function hashSitemapContent(content: string): string {
  return createHash('sha256').update(content).digest('hex');
}

export function trackingDocId(instanceId: string, feedpath: string): string {
  return `${instanceId}:${Buffer.from(feedpath).toString('base64url')}`;
}

export async function fetchSitemapText(url: string): Promise<string> {
  const res = await fetch(url);
  return res.text();
}

export interface SitemapSubmitCandidate {
  feedpath: string;
  contentHash: string;
  reason: 'hash_changed' | 'errors_stale';
}

export function evaluateSitemapSubmission(
  feedpath: string,
  contentHash: string,
  record: Record<string, unknown> | null,
  now = new Date(),
): SitemapSubmitCandidate | null {
  const should = shouldSubmitSitemap({
    contentHash,
    lastSubmittedHash:
      typeof record?.lastSubmittedHash === 'string'
        ? record.lastSubmittedHash
        : null,
    lastReadHasErrors: record?.lastReadHasErrors === true,
    lastReadAt:
      typeof record?.lastReadAt === 'string' ? record.lastReadAt : null,
    now,
  });
  if (!should) {
    return null;
  }
  const hashChanged =
    !record?.lastSubmittedHash || record.lastSubmittedHash !== contentHash;
  return {
    feedpath,
    contentHash,
    reason: hashChanged ? 'hash_changed' : 'errors_stale',
  };
}

export async function resolveSitemapSeeds(
  ctx: PackToolContext | (PackJobContext & { instanceId: string }),
): Promise<string[]> {
  const instanceId =
    'instanceId' in ctx && typeof ctx.instanceId === 'string'
      ? ctx.instanceId
      : null;
  if (!instanceId) {
    return [];
  }
  const raw = ctx.store.get('instances', instanceId);
  const profile = raw?.profile as
    | { domain?: { value?: string } }
    | undefined;
  const value = profile?.domain?.value;
  if (typeof value !== 'string' || !value.length) {
    return [];
  }
  const base = value.startsWith('http') ? value : `https://${value}`;
  const origin = new URL(base).origin;
  try {
    const robots = await fetch(`${origin}/robots.txt`).then((r) => r.text());
    const sitemapLines = robots
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.toLowerCase().startsWith('sitemap:'))
      .map((l) => l.slice(l.indexOf(':') + 1).trim());
    if (sitemapLines.length > 0) {
      return sitemapLines;
    }
  } catch {
    // fall through
  }
  return [`${origin}/sitemap.xml`];
}

export async function submitStaleSitemapsForInstance(
  ctx: PackJobContext & { instanceId: string; workspaceId: string },
): Promise<{ submitted: string[] }> {
  if (!ctx.connections) {
    return { submitted: [] };
  }
  const instance = ctx.store.get('instances', ctx.instanceId);
  const settings = (instance?.settings ?? {}) as {
    searchConsoleProperty?: string;
  };
  const siteUrl = settings.searchConsoleProperty;
  if (!siteUrl) {
    return { submitted: [] };
  }

  const seeds = await resolveSitemapSeeds(ctx);
  const fetchText = fetchSitemapText;
  const feedpaths = await collectSitemapUrls(fetchText, seeds);
  const client = await createGoogleSearchConsoleClient(ctx.connections);
  const submitted: string[] = [];
  const now = new Date();

  for (const feedpath of seeds) {
    const xml = await fetchText(feedpath);
    const contentHash = hashSitemapContent(xml);
    const id = trackingDocId(ctx.instanceId, feedpath);
    const record = ctx.store.get(SEO_SITEMAP_TRACKING_COLLECTION, id);
    const candidate = evaluateSitemapSubmission(
      feedpath,
      contentHash,
      record,
      now,
    );
    if (!candidate) {
      ctx.store.put(SEO_SITEMAP_TRACKING_COLLECTION, {
        id,
        instanceId: ctx.instanceId,
        workspaceId: ctx.workspaceId,
        feedpath,
        contentHash,
        lastReadAt: now.toISOString(),
        lastReadHasErrors: record?.lastReadHasErrors === true,
        lastSubmittedAt:
          typeof record?.lastSubmittedAt === 'string'
            ? record.lastSubmittedAt
            : undefined,
        lastSubmittedHash:
          typeof record?.lastSubmittedHash === 'string'
            ? record.lastSubmittedHash
            : undefined,
      });
      continue;
    }
    await client.submitSitemap(siteUrl, feedpath);
    submitted.push(feedpath);
    ctx.store.put(SEO_SITEMAP_TRACKING_COLLECTION, {
      id,
      instanceId: ctx.instanceId,
      workspaceId: ctx.workspaceId,
      feedpath,
      contentHash,
      lastSubmittedAt: now.toISOString(),
      lastSubmittedHash: contentHash,
      lastReadAt: now.toISOString(),
      lastReadHasErrors: false,
    });
  }

  void feedpaths;
  return { submitted };
}