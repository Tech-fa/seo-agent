import type { PackGuardRule } from '../../../core/sdk';
import {
  checkOnpageEvidenceGate,
  SEO_ONPAGE_EVIDENCE_RULE_ID,
} from '../onpage/evidence-gate';
import {
  BUSINESS_DETAILS_SOURCE_MESSAGE,
  BUSINESS_DETAILS_SOURCE_RULE_ID,
  checkBusinessDetailsSource,
} from '../local-business/details-source-gate';
import {
  checkNewPageQualityGate,
  SEO_NEWPAGE_QUALITY_RULE_ID,
} from '../newpage/quality-gate';
import {
  checkTrackingCodeGate,
  SEO_TRACKING_CODE_RULE_ID,
} from '../lead-tracking/tracking-code-gate';
import {
  checkNewPageProofGate,
  SEO_NEWPAGE_PROOF_RULE_ID,
} from '../newpage/proof-gate';
import { inspectDiff, inspectUrlChange, SEO_GUARD_RULE_IDS } from './inspect';

function rule(id: string, description: string): PackGuardRule {
  return {
    id,
    description,
    mandatory: true,
    check: (ctx) => {
      const refusal = inspectDiff(ctx);
      if (!refusal) {
        return true;
      }
      return refusal.ruleId !== id;
    },
  };
}

export const seoGuardRules: PackGuardRule[] = [
  rule(SEO_GUARD_RULE_IDS.robots, 'Refuse widening Disallow in robots.txt'),
  rule(SEO_GUARD_RULE_IDS.noindex, 'Refuse adding noindex'),
  rule(SEO_GUARD_RULE_IDS.pageDelete, 'Refuse deleting a page source file'),
  rule(
    SEO_GUARD_RULE_IDS.sitemapRemove,
    'Refuse removing a URL from the sitemap',
  ),
  rule(
    SEO_GUARD_RULE_IDS.canonical,
    'Refuse changing or removing a canonical',
  ),
  rule(SEO_GUARD_RULE_IDS.redirect, 'Refuse adding a redirect'),
  rule(
    SEO_GUARD_RULE_IDS.outsideSources,
    'Refuse edits outside profile page, content and sitemap sources',
  ),
  {
    id: SEO_GUARD_RULE_IDS.urlImpressions,
    description: 'Refuse changing the URL of a page with impressions in the last 90 days',
    mandatory: true,
    check: (ctx) => inspectUrlChange(ctx) === null,
  },
  {
    id: SEO_ONPAGE_EVIDENCE_RULE_ID,
    description: 'missing_evidence',
    mandatory: true,
    check: (ctx) => checkOnpageEvidenceGate(ctx),
  },
  {
    id: SEO_NEWPAGE_QUALITY_RULE_ID,
    description: 'new_page_quality',
    mandatory: true,
    check: (ctx) => checkNewPageQualityGate(ctx),
  },
  {
    id: BUSINESS_DETAILS_SOURCE_RULE_ID,
    description: BUSINESS_DETAILS_SOURCE_MESSAGE,
    mandatory: true,
    check: (ctx) => checkBusinessDetailsSource(ctx),
  },
  {
    id: SEO_TRACKING_CODE_RULE_ID,
    description:
      'Refuse adding tracking code: it can need visitor consent, so recommend it to the owner instead',
    mandatory: true,
    check: (ctx) => checkTrackingCodeGate(ctx),
  },
  {
    id: SEO_NEWPAGE_PROOF_RULE_ID,
    description:
      'missing_proof: seo.newpage_proof has not found enough real proof for this page topic in this pass. Ask the owner with seo.newpage_ask_owner, or improve an existing page.',
    mandatory: true,
    check: (ctx) => checkNewPageProofGate(ctx),
  },
];

export {
  inspectSeoGuard,
  seoGuardAllowsChange,
  SEO_GUARD_RULE_IDS,
} from './inspect';