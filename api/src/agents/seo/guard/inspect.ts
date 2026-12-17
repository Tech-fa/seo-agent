import type { PackGuardContext } from '../../../core/sdk';
import {
  collectAllowedSourcePaths,
  impressionsLast90Days,
  readSeoDiscoveryProfile,
  readSeoRankings,
  touchedPathsFromEntries,
} from './profile-access';
import {
  detectsCanonicalRemovedOrChanged,
  detectsNoindexAdded,
  detectsPageDeletion,
  detectsRedirectAdded,
  detectsRobotsDisallowWidening,
  detectsSitemapEntryRemoved,
  pagePathsWithUrlChange,
} from './detectors';

export const SEO_GUARD_RULE_IDS = {
  urlImpressions: 'url-change-impressions',
  robots: 'robots-disallow',
  noindex: 'meta-noindex',
  pageDelete: 'page-delete',
  sitemapRemove: 'sitemap-remove',
  canonical: 'canonical-change',
  redirect: 'redirect-add',
  outsideSources: 'outside-sources',
} as const;

export type SeoGuardRuleId =
  (typeof SEO_GUARD_RULE_IDS)[keyof typeof SEO_GUARD_RULE_IDS];

export interface SeoGuardRefusal {
  ruleId: SeoGuardRuleId;
  message: string;
}

export function inspectSeoGuard(
  ctx: PackGuardContext,
): SeoGuardRefusal | null {
  const profile = readSeoDiscoveryProfile(ctx);
  const rankings = readSeoRankings(ctx);

  if (detectsRobotsDisallowWidening(ctx.diff)) {
    return {
      ruleId: SEO_GUARD_RULE_IDS.robots,
      message: 'Refuse widening Disallow in robots.txt',
    };
  }

  if (detectsNoindexAdded(ctx.diff)) {
    return {
      ruleId: SEO_GUARD_RULE_IDS.noindex,
      message: 'Refuse adding noindex',
    };
  }

  if (detectsPageDeletion(ctx.entries)) {
    return {
      ruleId: SEO_GUARD_RULE_IDS.pageDelete,
      message: 'Refuse deleting a page source file',
    };
  }

  if (detectsSitemapEntryRemoved(ctx.diff)) {
    return {
      ruleId: SEO_GUARD_RULE_IDS.sitemapRemove,
      message: 'Refuse removing a URL from the sitemap',
    };
  }

  if (detectsCanonicalRemovedOrChanged(ctx.diff)) {
    return {
      ruleId: SEO_GUARD_RULE_IDS.canonical,
      message: 'Refuse changing or removing a canonical',
    };
  }

  if (detectsRedirectAdded(ctx.diff)) {
    return {
      ruleId: SEO_GUARD_RULE_IDS.redirect,
      message: 'Refuse adding a redirect',
    };
  }

  if (profile) {
    const allowed = collectAllowedSourcePaths(profile);
    const touched = touchedPathsFromEntries(ctx.entries);
    for (const path of touched) {
      const norm = path.replace(/^\.\//, '').replace(/\\/g, '/');
      if (!allowed.has(norm)) {
        return {
          ruleId: SEO_GUARD_RULE_IDS.outsideSources,
          message: 'Refuse edits outside profile page, content and sitemap sources',
        };
      }
    }

    const urlPaths = pagePathsWithUrlChange(ctx.diff, ctx.entries, profile);
    for (const pagePath of urlPaths) {
      const impressions = impressionsLast90Days(pagePath, rankings);
      if (impressions > 0) {
        return {
          ruleId: SEO_GUARD_RULE_IDS.urlImpressions,
          message:
            'Refuse changing the URL of a page with Search Console impressions in the last 90 days',
        };
      }
    }
  }

  return null;
}

export function runSeoGuardRule(
  ruleId: SeoGuardRuleId,
  ctx: PackGuardContext,
): boolean {
  const refusal = inspectSeoGuard(ctx);
  if (!refusal) {
    return true;
  }
  return refusal.ruleId !== ruleId;
}

export function seoGuardAllowsChange(ctx: PackGuardContext): boolean {
  return inspectSeoGuard(ctx) === null;
}