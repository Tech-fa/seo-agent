import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import ViewsPanel from './ViewsPanel.vue';

describe('ViewsPanel (AC-4)', () => {
  it('shows a view when view.updated arrives without reload', async () => {
    const wrapper = mount(ViewsPanel, {
      props: {
        instanceId: 'inst-1',
        debugViews: [],
      },
    });

    expect(wrapper.text()).not.toContain('Fresh chart');

    const exposed = wrapper.vm as { applyStreamPayload: (data: Record<string, unknown>) => void };
    exposed.applyStreamPayload({
      type: 'view.updated',
      view: {
        id: 'test-pack.live',
        title: 'Fresh chart',
        widgets: [
          {
            type: 'markdown',
            options: { content: 'Updated live' },
          },
        ],
      },
    });
    await wrapper.vm.$nextTick();

    expect(wrapper.text()).toContain('Fresh chart');
    expect(wrapper.text()).toContain('Updated live');
  });
});