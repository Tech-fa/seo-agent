export const SEO_LINKS_COLLECTION = 'seo_links' as const;
export const SEO_DIRECTORIES_COLLECTION = 'seo_directories' as const;
export const SEO_MENTIONS_COLLECTION = 'seo_mentions' as const;

export const SEO_OUTREACH_ACTION = 'outreach' as const;
export const SEO_DIRECTORY_SUBMISSION_ACTION = 'directorySubmission' as const;

export const DIRECTORY_REFUSAL_RULES = [
  'paid_dofollow',
  'link_exchange',
  'article_directory',
  'generic_link_directory',
  'missing_relevance_evidence',
  'missing_editorial_evidence',
] as const;

export type DirectoryRefusalRule = (typeof DIRECTORY_REFUSAL_RULES)[number];

export interface DirectoryCandidateInput {
  url: string;
  name?: string;
  relevanceEvidence: string;
  editorialReviewEvidence: string;
  offersPaidDofollow?: boolean;
  isLinkExchange?: boolean;
  isArticleDirectory?: boolean;
  isGenericLinkDirectory?: boolean;
}

export type MentionSource = 'referring_domain' | 'press' | 'partner';

export interface UnlinkedMentionInput {
  pageUrl: string;
  source: MentionSource;
  brandMentioned: boolean;
  hasLinkToSite: boolean;
  contactEmail?: string;
  contactUrl?: string;
  foundFromUrl: string;
}

export interface DirectoryFormFieldPlan {
  selector: string;
  value: string;
  kind: 'text' | 'textarea' | 'select';
}

export interface DirectorySubmissionDraft {
  directoryUrl: string;
  directoryId?: string;
  summary: string;
  fields: DirectoryFormFieldPlan[];
  submitSelector: string;
}

export interface OutreachDraftInput {
  to: string;
  subject: string;
  body: string;
  contactKind: 'first' | 'follow_up';
  summary?: string;
}