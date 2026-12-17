/** Position bands for CTR comparison (FR-SEO-ONP-02). */
export function positionBand(position: number): number {
  if (position <= 3) {
    return 1;
  }
  if (position <= 10) {
    return 2;
  }
  if (position <= 20) {
    return 3;
  }
  return 4;
}

export function median(values: number[]): number {
  if (values.length === 0) {
    return 0;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return (sorted[mid - 1]! + sorted[mid]!) / 2;
  }
  return sorted[mid]!;
}