import type { PackGuardContext } from '../../../core/sdk';
import { normalizePageUrl } from './evidence';

export const SEO_ONPAGE_EVIDENCE_RULE_ID = 'onpage-missing-evidence' as const;

const ONPAGE_TOOL_PREFIX = 'seo.onpage_';

export interface RunToolCall {
  name: string;
  arguments?: Record<string, unknown>;
  error?: string;
  resultSummary?: string;
}

export function readRunToolCalls(
  ctx: Pick<PackGuardContext, 'guardSupplement'>,
): RunToolCall[] {
  const raw = ctx.guardSupplement?.runToolCalls;
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw as RunToolCall[];
}

function urlsFromToolCall(call: RunToolCall): string[] {
  const urls: string[] = [];
  const args = call.arguments ?? {};
  for (const key of ['url', 'target']) {
    const v = args[key];
    if (typeof v === 'string') {
      urls.push(normalizePageUrl(v));
    }
  }
  if (call.resultSummary && !call.error) {
    try {
      const parsed = JSON.parse(call.resultSummary) as {
        url?: string;
        urls?: string[];
        urlA?: string;
        urlB?: string;
      };
      if (typeof parsed.url === 'string') {
        urls.push(normalizePageUrl(parsed.url));
      }
      if (Array.isArray(parsed.urls)) {
        for (const u of parsed.urls) {
          if (typeof u === 'string') {
            urls.push(normalizePageUrl(u));
          }
        }
      }
      if (typeof parsed.urlA === 'string') {
        urls.push(normalizePageUrl(parsed.urlA));
      }
      if (typeof parsed.urlB === 'string') {
        urls.push(normalizePageUrl(parsed.urlB));
      }
    } catch {
      // resultSummary is plain text
    }
  }
  return urls;
}

export function runHasOnpageEvidenceForUrl(
  toolCalls: RunToolCall[],
  url: string,
): boolean {
  const target = normalizePageUrl(url);
  for (const call of toolCalls) {
    if (!call.name.startsWith(ONPAGE_TOOL_PREFIX) || call.error) {
      continue;
    }
    if (call.name === 'seo.onpage_important_urls') {
      continue;
    }
    if (call.name === 'seo.onpage_cannibalization') {
      const urls = urlsFromToolCall(call);
      if (urls.includes(target)) {
        return true;
      }
      continue;
    }
    const urls = urlsFromToolCall(call);
    if (urls.includes(target)) {
      return true;
    }
  }
  return false;
}

export function isSeoPageChangeKind(changeKind: string | undefined): boolean {
  if (!changeKind) {
    return false;
  }
  return changeKind === 'page' || changeKind === 'seo.page';
}

/** Returns false when guard should refuse (missing on-page evidence). */
export function checkOnpageEvidenceGate(ctx: PackGuardContext): boolean {
  const supplement = ctx.guardSupplement ?? {};
  const changeKind = String(supplement.proposeChangeKind ?? '');
  if (!isSeoPageChangeKind(changeKind)) {
    return true;
  }
  const targets = supplement.proposeTargets;
  if (!Array.isArray(targets) || targets.length === 0) {
    return true;
  }
  const toolCalls = readRunToolCalls(ctx);
  for (const rawTarget of targets) {
    if (typeof rawTarget !== 'string') {
      continue;
    }
    if (!runHasOnpageEvidenceForUrl(toolCalls, rawTarget)) {
      return false;
    }
  }
  return true;
}