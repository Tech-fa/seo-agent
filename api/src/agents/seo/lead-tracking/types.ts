export const SEO_LEAD_TRACKING_COLLECTION = 'seo_lead_tracking' as const;

/** The finding covers the site, so there is at most one open per instance. */
export const LEAD_TRACKING_FINDING_CATEGORY = 'lead-tracking-missing' as const;

export const LEAD_TRACKING_WINDOW_DAYS = 28;

export type LeadActionType = 'phone' | 'email' | 'form';

/** Something a visitor can use on a page to get in touch. */
export interface LeadActionFact {
  type: LeadActionType;
  /** Phone number, email address, or a short name for the form. */
  target: string;
}

export interface LeadActionGroup extends LeadActionFact {
  pageCount: number;
  /** At most `MAX_PAGES_PER_ACTION`; `pageCount` is always the full number. */
  pages: string[];
}

export interface Ga4EventCount {
  name: string;
  count: number;
}

/** What GA4 answered for the window. */
export interface KeyEventCheck {
  /** `null`: no property is linked. */
  property: string | null;
  checkedAt: string;
  windowStart?: string;
  windowEnd?: string;
  /** Events GA4 counted as key events. */
  keyEvents: Ga4EventCount[];
  /** Every event GA4 received, key event or not. */
  events: Ga4EventCount[];
}

export type LeadTrackingStatus =
  /** No GA4 property is linked, so nothing can be said. */
  | 'no_property'
  /** Linked, but there is no recent answer from GA4. */
  | 'not_checked'
  /** GA4 has no key events, and no crawl has looked for lead actions. */
  | 'not_crawled'
  /** GA4 has key events. */
  | 'tracked'
  /** Lead actions exist and GA4 has no key events: this raises the finding. */
  | 'not_tracked'
  /** GA4 has no key events, and the crawl found no lead action. */
  | 'no_lead_actions';

export interface LeadTrackingReport {
  status: LeadTrackingStatus;
  message: string;
  howToFix: string[];
  /** How many different actions the site has. */
  leadActionCount: number;
  /** At most `MAX_ACTIONS_KEPT`, the ones on most pages first. */
  leadActions: LeadActionGroup[];
}
