import {
  computeCtrGap,
  findCannibalizationPairs,
  findLinkCandidates,
  isWeakCtr,
  rankImportantUrls,
} from './evidence';
import {
  cannibalSixAlternations,
  cannibalThreeAlternations,
  ctrGapLowImpressionsRow,
  ctrGapSiteRows,
  importantUrlRankingRows,
  linkCandidatePages,
  linkCandidateRankings,
} from './fixtures/evidence-fixtures';

const NOW = new Date('2026-12-16T12:00:00Z');

describe('onpage evidence (AC-1, AC-2)', () => {
  it('flags weak CTR with enough impressions and band median', () => {
    const gap = computeCtrGap('https://www.example.com/weak', ctrGapSiteRows, NOW);
    const main = gap.queries.find((q) => q.query === 'main query');
    expect(main?.position).toBeCloseTo(3, 1);
    expect(main?.bandMedianCtr).toBeCloseTo(0.09, 2);
    expect(main?.ctr).toBeCloseTo(0.04, 3);
    expect(isWeakCtr(0.04, 0.09, 500)).toBe(true);
    expect(main?.weak).toBe(true);
    expect(gap.weakTitleOrMeta).toBe(true);
  });

  it('does not flag weak CTR below 200 impressions', () => {
    const gap = computeCtrGap(
      'https://www.example.com/weak',
      ctrGapLowImpressionsRow,
      NOW,
    );
    const main = gap.queries.find((q) => q.query === 'main query');
    expect(main?.impressions).toBe(150);
    expect(main?.weak).toBe(false);
    expect(gap.weakTitleOrMeta).toBe(false);
  });

  it('ranks important URLs by clicks then impressions then key events', () => {
    const ranked = rankImportantUrls(
      importantUrlRankingRows,
      [
        { path: '/c', keyEventsOrganic: 5 },
        { path: '/a', keyEventsOrganic: 1 },
        { path: '/b', keyEventsOrganic: 0 },
      ],
      NOW,
    );
    expect(ranked.map((r) => r.url)).toEqual([
      'https://www.example.com/c',
      'https://www.example.com/a',
      'https://www.example.com/b',
    ]);
  });

  it('returns at most three non-linking link candidates ordered by strength', () => {
    const candidates = findLinkCandidates(
      'https://www.example.com/target',
      linkCandidateRankings,
      linkCandidatePages,
      NOW,
    );
    expect(candidates.length).toBeLessThanOrEqual(3);
    expect(candidates.map((c) => c.url)).toEqual([
      'https://www.example.com/strong',
      'https://www.example.com/mid',
    ]);
    expect(candidates.every((c) => c.sharedQueries.includes('shared topic'))).toBe(
      true,
    );
    expect(candidates[0]!.clicks).toBeGreaterThan(candidates[1]!.clicks);
  });

  it('reports cannibalization when alternating at least five times', () => {
    const pairs = findCannibalizationPairs(cannibalSixAlternations, NOW);
    expect(pairs.length).toBeGreaterThan(0);
    expect(pairs[0]!.alternatingDays).toBeGreaterThanOrEqual(5);
  });

  it('does not report cannibalization with only three alternations', () => {
    const pairs = findCannibalizationPairs(cannibalThreeAlternations, NOW);
    expect(pairs).toHaveLength(0);
  });
});