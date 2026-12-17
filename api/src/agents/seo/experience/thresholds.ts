import type { CruxCategory, CruxMetric } from './types';

/** D1 — Google Core Web Vitals thresholds (good / poor). */
export const LCP_GOOD_MS = 2500;
export const LCP_POOR_MS = 4000;
export const INP_GOOD_MS = 200;
export const INP_POOR_MS = 500;
export const CLS_GOOD = 0.1;
export const CLS_POOR = 0.25;

export function metricNeedsAttention(category: CruxCategory): boolean {
  return category === 'AVERAGE' || category === 'SLOW';
}

export function lcpSeverity(
  metric: CruxMetric,
): 'high' | 'medium' | 'low' | null {
  if (!metricNeedsAttention(metric.category)) {
    return null;
  }
  return metric.category === 'SLOW' ? 'high' : 'medium';
}

export function inpSeverity(
  metric: CruxMetric,
): 'high' | 'medium' | 'low' | null {
  if (!metricNeedsAttention(metric.category)) {
    return null;
  }
  return metric.category === 'SLOW' ? 'high' : 'medium';
}

export function clsSeverity(
  metric: CruxMetric,
): 'high' | 'medium' | 'low' | null {
  if (!metricNeedsAttention(metric.category)) {
    return null;
  }
  return metric.category === 'SLOW' ? 'high' : 'medium';
}