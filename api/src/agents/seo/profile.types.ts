export type SeoRendering = 'static' | 'ssr' | 'spa' | 'mixed';

export interface SeoDomainEvidence {
  kind: string;
  detail: string;
}

export interface SeoDomain {
  value: string;
  evidence: SeoDomainEvidence[];
}

export interface SeoSourceMap {
  titles: string[];
  meta: string[];
  canonical: string[];
  jsonld: string[];
  links: string[];
  sitemap: string[];
}

export interface SeoPageInventoryEntry {
  path: string;
  sourceFiles: string[];
  template?: string;
  dynamic?: boolean;
}

export interface SeoDiscoveryProfile {
  domain: SeoDomain;
  framework: string;
  rendering: SeoRendering;
  sources: SeoSourceMap;
  buildCommand: string;
  pages: SeoPageInventoryEntry[];
  changedFilesSinceDiscovery?: number;
  lastDiscoveryAt?: string;
}

export interface SeoRankingRow {
  page: string;
  date: string;
  impressions: number;
  clicks?: number;
}