import type { PackGuardContext } from '../../../core/sdk';
import { comparablePath } from '../newpage/parse-content';
import {
  collectAllowedSourcePaths,
  pathsWithImpressionsLast90Days,
  readSeoDiscoveryProfile,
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

/** Every rule that needs only the diff and the profile. */
export function inspectDiff(ctx: PackGuardContext): SeoGuardRefusal | null {
  const profile = readSeoDiscoveryProfile(ctx);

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
  }

  return null;
}

/** Apart from `inspectDiff`, because it reads 90 days of search data. */
export function inspectUrlChange(ctx: PackGuardContext): SeoGuardRefusal | null {
  const profile = readSeoDiscoveryProfile(ctx);
  const changed = profile ? pagePathsWithUrlChange(ctx.diff, ctx.entries, profile) : [];
  if (!profile || changed.length === 0) {
    return null;
  }
  const shown = pathsWithImpressionsLast90Days(ctx, profile);
  if (!changed.some((path) => shown.has(comparablePath(path)))) {
    return null;
  }
  return {
    ruleId: SEO_GUARD_RULE_IDS.urlImpressions,
    message:
      'Refuse changing the URL of a page with Search Console impressions in the last 90 days',
  };
}

export function inspectSeoGuard(ctx: PackGuardContext): SeoGuardRefusal | null {
  return inspectDiff(ctx) ?? inspectUrlChange(ctx);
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