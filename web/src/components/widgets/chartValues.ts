/** Sent by the API in place of a zero that nothing records. */
export const NOT_MEASURED = 'not measured';

export interface ChartValues {
  /** `null` leaves a gap in the chart. */
  values: Array<number | null>;
  /** True when there is nothing to draw because no value is measured. */
  noneMeasured: boolean;
}

export function toChartValues(
  rows: Array<Record<string, unknown>>,
  valueKey: string,
): ChartValues {
  const values = rows.map((row) =>
    row[valueKey] === NOT_MEASURED ? null : Number(row[valueKey] ?? 0),
  );
  return {
    values,
    noneMeasured: values.length > 0 && values.every((value) => value === null),
  };
}
