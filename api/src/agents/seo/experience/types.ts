export type CruxCategory = 'FAST' | 'AVERAGE' | 'SLOW' | 'NONE';

export type PsiStrategy = 'mobile' | 'desktop';

export interface CruxMetric {
  p75: number;
  category: CruxCategory;
}

export interface CruxFieldMetrics {
  lcp: CruxMetric | null;
  inp: CruxMetric | null;
  cls: CruxMetric | null;
  urlId: string | null;
  originId: string | null;
}

export interface PsiLabScores {
  performance: number | null;
  accessibility: number | null;
  bestPractices: number | null;
  seo: number | null;
}

export interface SeoPsiDocument {
  id: string;
  workspaceId: string;
  instanceId: string;
  url: string;
  strategy: PsiStrategy;
  fetchedAt: string;
  field: CruxFieldMetrics | null;
  lab: PsiLabScores;
  rawHasFieldData: boolean;
}

export interface PsiClient {
  runPageSpeed(url: string, strategy: PsiStrategy): Promise<unknown>;
}