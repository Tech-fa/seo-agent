import type { PackToolDefinition } from '../../../core/sdk';
import type { SeoFindingDocument } from '../crawl/types';
import { getLeadTracking } from './store';
import { LEAD_TRACKING_FINDING_CATEGORY, type LeadActionGroup } from './types';

/** Tool answers are cut at 2,000 characters, so the reason and the fix come first. */
const MAX_ACTIONS_SHOWN = 10;
const MAX_PAGES_SHOWN = 3;

function brief(leadActions: LeadActionGroup[]): LeadActionGroup[] {
  return leadActions.slice(0, MAX_ACTIONS_SHOWN).map((action) => ({
    ...action,
    pages: action.pages.slice(0, MAX_PAGES_SHOWN),
  }));
}

/**
 * Findings for a tool answer. The lead tracking one is long and has its own
 * tool, so it goes last and in brief, and cannot push the others out.
 */
export function leadTrackingFindingLast<T>(documents: T[]): T[] {
  const findings = documents as unknown as SeoFindingDocument[];
  const isLeadTracking = (finding: SeoFindingDocument): boolean =>
    finding.category === LEAD_TRACKING_FINDING_CATEGORY;
  return [
    ...findings.filter((finding) => !isLeadTracking(finding)),
    ...findings.filter(isLeadTracking).map((finding) => ({
      ...finding,
      evidence: {
        ...finding.evidence,
        leadActions: brief(finding.evidence.leadActions as LeadActionGroup[]),
      },
    })),
  ] as unknown as T[];
}

export const leadTrackingTools: PackToolDefinition[] = [
  {
    name: 'lead_tracking_report',
    description:
      'Say whether the site records its leads: phone links, email links and forms found by the crawl, against the key events GA4 received in the last 28 days. Report the answer to the owner; never add tracking code.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    readOnly: true,
    shareable: true,
    handler: async (ctx) => {
      const { status, message, howToFix, leadActionCount, leadActions, check } =
        getLeadTracking(ctx.store, ctx.instanceId);
      return {
        status,
        message,
        howToFix,
        keyEvents: check?.keyEvents ?? [],
        checkedAt: check?.checkedAt || null,
        leadActionCount,
        leadActions: brief(leadActions),
      };
    },
  },
];
