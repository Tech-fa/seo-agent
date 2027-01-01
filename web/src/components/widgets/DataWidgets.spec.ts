import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ListWidget from './ListWidget.vue';
import TableWidget from './TableWidget.vue';
import type { ViewWidget } from './viewTypes';

function answer(rows: Array<Record<string, unknown>>): void {
  vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => ({ rows }) }));
}

const query = { collection: 'seo_analytics' };

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('table', () => {
  it('shows a figure that is not measured as it came', async () => {
    answer([{ path: '/', keyEventsTotal: 'not measured' }]);
    const wrapper = mount(TableWidget, {
      props: { instanceId: 'i', widget: { type: 'table', query } },
    });
    await flushPromises();
    expect(wrapper.findAll('td').map((td) => td.text())).toEqual(['/', 'not measured']);
  });
});

describe('list', () => {
  const widget: ViewWidget = {
    type: 'list',
    query,
    options: { labelField: 'advice', emptyText: 'Not checked yet.' },
  };

  async function show(rows: Array<Record<string, unknown>>): Promise<string> {
    answer(rows);
    const wrapper = mount(ListWidget, { props: { instanceId: 'i', widget } });
    expect(wrapper.text()).toBe('');
    await flushPromises();
    return wrapper.text();
  }

  it('says why it is empty, once it knows', async () => {
    expect(await show([])).toBe('Not checked yet.');
    expect(await show([{ advice: 'All good' }])).toBe('All good');
  });
});
