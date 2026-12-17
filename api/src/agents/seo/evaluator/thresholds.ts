import type { IStoreService } from '../../../core/sdk';
import type { MeasurementThresholds } from './types';

const DEFAULTS: MeasurementThresholds = {
  positionWorsenBeyondControl: 3,
  clicksDropPercentBeyondControl: 25,
  minImpressionsInWindow: 100,
};

export function readMeasurementThresholds(
  store: IStoreService,
  instanceId: string,
): MeasurementThresholds {
  const instance = store.get('instances', instanceId);
  const raw = instance?.settings as
    | { measurementThresholds?: Partial<MeasurementThresholds> }
    | undefined;
  const fromSettings = raw?.measurementThresholds ?? {};
  return {
    positionWorsenBeyondControl:
      fromSettings.positionWorsenBeyondControl ??
      DEFAULTS.positionWorsenBeyondControl,
    clicksDropPercentBeyondControl:
      fromSettings.clicksDropPercentBeyondControl ??
      DEFAULTS.clicksDropPercentBeyondControl,
    minImpressionsInWindow:
      fromSettings.minImpressionsInWindow ?? DEFAULTS.minImpressionsInWindow,
  };
}