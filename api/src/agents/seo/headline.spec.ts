import { computeSeoHeadlineFromRows } from './headline';

describe('seo headline (AC-5)', () => {
  it('sums 28-day clicks and trend vs the previous 28 days', () => {
    const lastDay = '2026-03-01';
    const rows = [];
    for (let i = 0; i < 56; i += 1) {
      const day = new Date(Date.parse(lastDay) - i * 86_400_000);
      const key = day.toISOString().slice(0, 10);
      rows.push({
        date: key,
        clicks: i < 28 ? 10 : 5,
        page: 'https://example.com/',
      });
    }
    const metric = computeSeoHeadlineFromRows(rows, lastDay);
    expect(metric.value).toBe(280);
    expect(metric.previousValue).toBe(140);
    expect(metric.trend).toBe(100);
    expect(metric.label).toBe('28-day organic clicks');
  });
});