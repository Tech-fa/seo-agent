import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import TableWidget from './TableWidget.vue';

const rows = [{ id: 'x', name: 'GPTBot', access: 'Blocked' }, { id: 'y', name: 'ClaudeBot', extra: 1 }];

async function headings(options?: Record<string, unknown>): Promise<string[]> {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ rows }))));
  const wrapper = mount(TableWidget, {
    props: { instanceId: 'i', widget: { type: 'table', query: { collection: 'c' }, options } },
  });
  await flushPromises();
  expect(wrapper.findAll('tbody tr')).toHaveLength(2);
  return wrapper.findAll('th').map((th) => th.text());
}

describe('TableWidget', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('shows the chosen columns in their order', async () => {
    expect(await headings({ columns: ['access', 'name'] })).toEqual(['access', 'name']);
  });

  it('shows every column when none are chosen', async () => {
    for (const options of [undefined, {}, { columns: [] }]) {
      expect(await headings(options)).toEqual(['id', 'name', 'access', 'extra']);
    }
  });
});
