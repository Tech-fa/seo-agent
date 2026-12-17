import {
  verdictForNewPage,
  verdictForPageChange,
  verdictFromSyntheticClicks,
  verdictFromSyntheticPosition,
} from './verdict';

const thresholds = {
  positionWorsenBeyondControl: 3,
  clicksDropPercentBeyondControl: 25,
  minImpressionsInWindow: 100,
};

describe('seo rank verdict (AC-3)', () => {
  it('returns keep, revert, keep, inconclusive, revert for synthetic scenarios', () => {
    expect(
      verdictFromSyntheticPosition(5, 4, thresholds, 200),
    ).toBe('keep');

    expect(
      verdictFromSyntheticPosition(5, 0, thresholds, 200),
    ).toBe('revert');

    expect(
      verdictFromSyntheticClicks(40, 30, thresholds, 200),
    ).toBe('keep');

    expect(
      verdictForPageChange({
        pageBaseline: { clicks: 100, impressions: 500, position: 10 },
        pageWindow: { clicks: 80, impressions: 60, position: 12 },
        controlBaseline: { clicks: 1000, impressions: 10000, position: 8 },
        controlWindow: { clicks: 900, impressions: 9000, position: 8 },
        thresholds,
      }),
    ).toBe('inconclusive');

    expect(
      verdictForNewPage({
        queries: ['gap query'],
        existingPages: [
          { page: 'https://www.example.com/old', baselineClicks: 100, windowClicks: 50 },
        ],
        controlBaselineClicks: 1000,
        controlWindowClicks: 900,
        thresholds,
        windowImpressions: 200,
      }),
    ).toBe('revert');
  });
});