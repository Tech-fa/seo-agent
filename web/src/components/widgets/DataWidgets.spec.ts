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
  const rows = [{ id: 'x1', path: '/', keyEventsTotal: 'not measured' }];
  async function headers(widget: ViewWidget): Promise<string[]> {
    answer(rows);
    const wrapper = mount(TableWidget, { props: { instanceId: 'i', widget } });
    await flushPromises();
    expect(wrapper.text()).toContain('not measured');
    return wrapper.findAll('th').map((th) => th.text());
  }

  it('shows the columns the view asks for, in that order', async () => {
    expect(
      await headers({ type: 'table', query, columns: ['keyEventsTotal', 'path'] }),
    ).toEqual(['keyEventsTotal', 'path']);
  });

  it('shows every field when the view asks for none', async () => {
    expect(await headers({ type: 'table', query })).toEqual([
      'id',
      'path',
      'keyEventsTotal',
    ]);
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
