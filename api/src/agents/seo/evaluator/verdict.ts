import type { PackChangeVerdict } from '../../../core/sdk';
import { percentDrop } from './metrics';
import type {
  MeasurementThresholds,
  NewPageVerdictInput,
  PeriodTotals,
  VerdictMetricsInput,
} from './types';

/** Without impressions the stored position is 0, which is not a place in the results. */
function hasFigures(totals: PeriodTotals): boolean {
  return totals.impressions > 0;
}

export function verdictForPageChange(input: VerdictMetricsInput): PackChangeVerdict {
  const { thresholds } = input;
  if (input.pageWindow.impressions < thresholds.minImpressionsInWindow) {
    return 'inconclusive';
  }
  if (!hasFigures(input.controlBaseline) || !hasFigures(input.controlWindow)) {
    return 'inconclusive';
  }
  if (!hasFigures(input.pageBaseline)) {
    // The page had no position and no clicks to lose.
    return 'keep';
  }

  const pagePositionDelta =
    input.pageWindow.position - input.pageBaseline.position;
  const controlPositionDelta =
    input.controlWindow.position - input.controlBaseline.position;
  const positionWorsenBeyondControl =
    pagePositionDelta - controlPositionDelta;

  if (positionWorsenBeyondControl > thresholds.positionWorsenBeyondControl) {
    return 'revert';
  }

  const pageClickDrop = percentDrop(
    input.pageBaseline.clicks,
    input.pageWindow.clicks,
  );
  const controlClickDrop = percentDrop(
    input.controlBaseline.clicks,
    input.controlWindow.clicks,
  );
  const clicksBeyondControl = pageClickDrop - controlClickDrop;
  if (clicksBeyondControl > thresholds.clicksDropPercentBeyondControl) {
    return 'revert';
  }

  return 'keep';
}

export function verdictForNewPage(input: NewPageVerdictInput): PackChangeVerdict {
  if (input.windowImpressions < input.thresholds.minImpressionsInWindow) {
    return 'inconclusive';
  }

  const controlDrop = percentDrop(
    input.controlBaselineClicks,
    input.controlWindowClicks,
  );

  for (const existing of input.existingPages) {
    const pageDrop = percentDrop(existing.baselineClicks, existing.windowClicks);
    const beyondControl = pageDrop - controlDrop;
    if (beyondControl > input.thresholds.clicksDropPercentBeyondControl) {
      return 'revert';
    }
  }

  return 'keep';
}

/** Synthetic scenario helpers for unit tests — deltas are position worsen amounts (positive = worse). */
export function verdictFromSyntheticPosition(
  pageWorsen: number,
  controlWorsen: number,
  thresholds: Pick<MeasurementThresholds, 'positionWorsenBeyondControl' | 'minImpressionsInWindow'>,
  windowImpressions: number,
): PackChangeVerdict {
  if (windowImpressions < thresholds.minImpressionsInWindow) {
    return 'inconclusive';
  }
  const beyond = pageWorsen - controlWorsen;
  return beyond > thresholds.positionWorsenBeyondControl ? 'revert' : 'keep';
}

export function verdictFromSyntheticClicks(
  pageDropPercent: number,
  controlDropPercent: number,
  thresholds: Pick<
    MeasurementThresholds,
    'clicksDropPercentBeyondControl' | 'minImpressionsInWindow'
  >,
  windowImpressions: number,
): PackChangeVerdict {
  if (windowImpressions < thresholds.minImpressionsInWindow) {
    return 'inconclusive';
  }
  const beyond = pageDropPercent - controlDropPercent;
  return beyond > thresholds.clicksDropPercentBeyondControl ? 'revert' : 'keep';
}