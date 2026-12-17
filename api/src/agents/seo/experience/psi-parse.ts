import type {
  CruxCategory,
  CruxFieldMetrics,
  CruxMetric,
  PsiLabScores,
  PsiStrategy,
} from './types';
import type { SeoPsiDocument } from './types';
import { createHash } from 'node:crypto';
import { normalizePageUrl } from './path-normalize';

function parseCategory(raw: unknown): CruxCategory {
  if (raw === 'FAST' || raw === 'AVERAGE' || raw === 'SLOW') {
    return raw;
  }
  return 'NONE';
}

function parseMetric(raw: unknown): CruxMetric | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const o = raw as { percentile?: unknown; category?: unknown };
  const p75 =
    typeof o.percentile === 'number' && Number.isFinite(o.percentile)
      ? o.percentile
      : null;
  if (p75 === null) {
    return null;
  }
  return { p75, category: parseCategory(o.category) };
}

function lighthouseScore(categories: unknown, key: string): number | null {
  if (!categories || typeof categories !== 'object') {
    return null;
  }
  const cat = (categories as Record<string, { score?: unknown }>)[key];
  if (!cat || typeof cat.score !== 'number') {
    return null;
  }
  return Math.round(cat.score * 100);
}

export function parsePsiResponse(
  body: unknown,
  input: {
    url: string;
    strategy: PsiStrategy;
    workspaceId: string;
    instanceId: string;
    fetchedAt: string;
  },
): { document: SeoPsiDocument; field: CruxFieldMetrics | null } {
  const root = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  const loading = root.loadingExperience as Record<string, unknown> | undefined;
  const originLoading = root.originLoadingExperience as
    | Record<string, unknown>
    | undefined;
  const lighthouse = root.lighthouseResult as Record<string, unknown> | undefined;

  const urlMetrics = (loading?.metrics ?? null) as Record<string, unknown> | null;
  const originMetrics = (originLoading?.metrics ?? null) as
    | Record<string, unknown>
    | null;

  const field: CruxFieldMetrics | null = urlMetrics
    ? {
        lcp: parseMetric(urlMetrics.LARGEST_CONTENTFUL_PAINT_MS),
        inp: parseMetric(urlMetrics.INTERACTION_TO_NEXT_PAINT),
        cls: parseMetric(urlMetrics.CUMULATIVE_LAYOUT_SHIFT_SCORE),
        urlId:
          typeof loading?.id === 'string' ? loading.id : null,
        originId:
          typeof originLoading?.id === 'string' ? originLoading.id : null,
      }
    : originMetrics
      ? {
          lcp: parseMetric(originMetrics.LARGEST_CONTENTFUL_PAINT_MS),
          inp: parseMetric(originMetrics.INTERACTION_TO_NEXT_PAINT),
          cls: parseMetric(originMetrics.CUMULATIVE_LAYOUT_SHIFT_SCORE),
          urlId: typeof loading?.id === 'string' ? loading.id : null,
          originId:
            typeof originLoading?.id === 'string' ? originLoading.id : null,
        }
      : null;

  const categories = lighthouse?.categories;
  const lab: PsiLabScores = {
    performance: lighthouseScore(categories, 'performance'),
    accessibility: lighthouseScore(categories, 'accessibility'),
    bestPractices: lighthouseScore(categories, 'best-practices'),
    seo: lighthouseScore(categories, 'seo'),
  };

  const normalizedUrl = normalizePageUrl(input.url);
  const id = psiDocumentId(normalizedUrl, input.strategy, input.fetchedAt);

  return {
    field,
    document: {
      id,
      workspaceId: input.workspaceId,
      instanceId: input.instanceId,
      url: normalizedUrl,
      strategy: input.strategy,
      fetchedAt: input.fetchedAt,
      field,
      lab,
      rawHasFieldData: field !== null,
    },
  };
}

export function psiDocumentId(
  url: string,
  strategy: PsiStrategy,
  fetchedAt: string,
): string {
  const raw = `${url}\n${strategy}\n${fetchedAt.slice(0, 10)}`;
  return createHash('sha256').update(raw).digest('hex');
}