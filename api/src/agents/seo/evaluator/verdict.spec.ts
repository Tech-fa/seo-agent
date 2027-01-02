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

describe('verdictForPageChange', () => {
  const noFigures = { clicks: 0, impressions: 0, position: 0 };
  const page = { clicks: 20, impressions: 500, position: 10 };
  const others = { clicks: 1000, impressions: 10000, position: 8 };
  const unchanged = {
    pageBaseline: page,
    pageWindow: page,
    controlBaseline: others,
    controlWindow: others,
    thresholds,
  };

  it('keeps a change when the page had no impressions before and now has a position', () => {
    expect(
      verdictForPageChange({
        ...unchanged,
        pageBaseline: noFigures,
        pageWindow: { clicks: 5, impressions: 500, position: 20 },
      }),
    ).toBe('keep');
  });

  it('keeps a change when the page had no impressions before and the other pages gain clicks', () => {
    expect(
      verdictForPageChange({
        ...unchanged,
        pageBaseline: noFigures,
        controlWindow: { ...others, clicks: 1500 },
      }),
    ).toBe('keep');
  });

  it('is inconclusive when the page had no impressions before and has too few after', () => {
    expect(
      verdictForPageChange({
        ...unchanged,
        pageBaseline: noFigures,
        pageWindow: { clicks: 1, impressions: 60, position: 20 },
      }),
    ).toBe('inconclusive');
  });

  it('is inconclusive when the other pages have no figures before the change', () => {
    expect(
      verdictForPageChange({ ...unchanged, controlBaseline: noFigures }),
    ).toBe('inconclusive');
  });

  it('is inconclusive when the other pages have no figures after the change', () => {
    expect(
      verdictForPageChange({ ...unchanged, controlWindow: noFigures }),
    ).toBe('inconclusive');
  });

  it('reverts when the position falls beyond the other pages', () => {
    expect(
      verdictForPageChange({ ...unchanged, pageWindow: { ...page, position: 14 } }),
    ).toBe('revert');
  });

  it('reverts when the clicks fall beyond the other pages', () => {
    expect(
      verdictForPageChange({ ...unchanged, pageWindow: { ...page, clicks: 10 } }),
    ).toBe('revert');
  });

  it('keeps a change when the page falls no more than the other pages', () => {
    expect(
      verdictForPageChange({
        ...unchanged,
        pageWindow: { ...page, clicks: 10, position: 14 },
        controlWindow: { ...others, clicks: 500, position: 12 },
      }),
    ).toBe('keep');
  });
});