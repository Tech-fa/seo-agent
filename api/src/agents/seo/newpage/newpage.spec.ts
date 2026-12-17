import { findGapClusters } from './gaps';
import { intentCheck } from './intent-check';
import { gapPageFacts, gapRankingRows } from './fixtures/gap-fixtures';

describe('newpage gaps and intent (AC-1)', () => {
  it('returns only the weak cluster and intentCheck refuses a covered cluster', () => {
    const gaps = findGapClusters({
      rankings: gapRankingRows,
      pageFacts: gapPageFacts,
    });
    expect(gaps).toHaveLength(1);
    expect(gaps[0]?.impressions).toBe(300);
    expect(gaps[0]?.bestPosition).toBe(18);
    expect(gaps[0]?.queries).toEqual(
      expect.arrayContaining(['widget sizing guide', 'widget size chart']),
    );

    const covered = intentCheck({
      cluster: {
        queries: ['premium widget review', 'best premium widget'],
        bestPage: '/reviews/premium-widget',
        bestPosition: 4,
      },
      pageFacts: gapPageFacts,
    });
    expect(covered.allowed).toBe(false);
    expect(covered.coveringPage).toBe('/reviews/premium-widget');

    const allowed = intentCheck({
      cluster: {
        queries: gaps[0]!.queries,
        bestPage: gaps[0]!.bestPage,
        bestPosition: gaps[0]!.bestPosition,
      },
      pageFacts: gapPageFacts,
    });
    expect(allowed.allowed).toBe(true);
  });
});