export const SEO_ANALYTICS_COLLECTION = 'seo_analytics' as const;
export const SEO_ANALYTICS_PULL_STATE_COLLECTION = 'seo_analytics_pull_state' as const;

export const ANALYTICS_FIRST_RUN_MONTHS = 16;
export const ANALYTICS_INCREMENTAL_OVERLAP_DAYS = 3;

export interface Ga4PropertyCandidate {
  property: string;
  displayName: string;
  account: string;
  matchScore: number;
}

export interface Ga4ReportRow {
  path: string;
  date: string;
  sessionsOrganic: number;
  engagedSessionsOrganic: number;
  keyEventsOrganic: number;
  sessionsTotal: number;
  engagedSessionsTotal: number;
  keyEventsTotal: number;
}

export interface Ga4EventRow {
  name: string;
  /** Times GA4 received the event. */
  count: number;
  /** How many of those counted as key events. */
  keyEvents: number;
}

export interface Ga4Client {
  listAccountSummaries(): Promise<
    import('./property-match').AccountSummaryInput[]
  >;
  runLandingPageReport(input: {
    property: string;
    startDate: string;
    endDate: string;
    organicOnly: boolean;
  }): Promise<
    {
      landingPagePlusQueryString: string;
      date: string;
      sessions: number;
      engagedSessions: number;
      keyEvents: number;
    }[]
  >;
  /** Every event the property received, by name. */
  runEventReport(input: {
    property: string;
    startDate: string;
    endDate: string;
  }): Promise<Ga4EventRow[]>;
}

/** Sessions that may come from an AI assistant, with where they came from. */
export interface AiSourceClient {
  runAiSourceReport(input: { property: string; startDate: string; endDate: string }): Promise<
    {
      landingPagePlusQueryString: string;
      date: string;
      source: string;
      medium: string;
      sessions: number;
      keyEvents: number;
    }[]
  >;
}

export interface SeoAnalyticsPullState {
  property?: string;
  dataThrough?: string;
  lastPullAt?: string;
  lastPullLocalDay?: string;
}