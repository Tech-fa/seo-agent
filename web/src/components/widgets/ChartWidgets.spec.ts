import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import BarChartWidget from './BarChartWidget.vue';
import LineChartWidget from './LineChartWidget.vue';
import type { ViewWidget } from './viewTypes';

const drawn = vi.hoisted(() => [] as Array<{ data: { datasets: Array<{ data: unknown[] }> } }>);

vi.mock('chart.js', () => {
  class Chart {
    static register(): void {}
    constructor(_canvas: unknown, config: (typeof drawn)[number]) {
      drawn.push(config);
    }
    destroy(): void {}
  }
  const part = {};
  return {
    Chart,
    LineController: part,
    LineElement: part,
    PointElement: part,
    BarController: part,
    BarElement: part,
    LinearScale: part,
    CategoryScale: part,
    Tooltip: part,
    Legend: part,
  };
});

const widget: ViewWidget = {
  type: 'line',
  title: 'Key events per day',
  query: {
    collection: 'seo_analytics',
    groupBy: 'date',
    metrics: [{ op: 'sum', field: 'keyEventsTotal', as: 'keyEvents' }],
  },
};

describe.each([
  ['line', LineChartWidget],
  ['bar', BarChartWidget],
])('%s chart', (_name, component) => {
  beforeEach(() => {
    drawn.length = 0;
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  async function show(values: unknown[]): Promise<string> {
    vi.stubGlobal('fetch', async () => ({
      ok: true,
      json: async () => ({
        rows: values.map((keyEvents, i) => ({ date: `2026-12-0${i + 1}`, keyEvents })),
      }),
    }));
    const wrapper = mount(component, { props: { instanceId: 'i', widget } });
    await flushPromises();
    return wrapper.text();
  }

  it('says "Not measured" instead of drawing a line of zeros', async () => {
    expect(await show(['not measured', 'not measured'])).toBe('Not measured');
    expect(drawn).toHaveLength(0);
  });

  it('leaves a gap for a day that was not measured', async () => {
    expect(await show([2, 'not measured', 0])).toBe('');
    expect(drawn[0]!.data.datasets[0]!.data).toEqual([2, null, 0]);
  });

  it('still draws an empty chart when there are no rows', async () => {
    expect(await show([])).toBe('');
    expect(drawn).toHaveLength(1);
  });
});
