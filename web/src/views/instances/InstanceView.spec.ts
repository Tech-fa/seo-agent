import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { router } from '../../router';
import { stubEventSource } from '../../test/event-source-mock';
import InstanceView from './InstanceView.vue';
import type { ViewDocument } from '../../components/widgets/viewTypes';

const debugViews: ViewDocument[] = [
  {
    id: 'view-1',
    title: 'Ops dashboard',
    instanceId: 'inst-1',
    body: { widgets: [] },
  },
];

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('InstanceView (AC-2)', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    stubEventSource();
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockImplementation(async (input: RequestInfo) => {
      const url = String(input);
      if (url === '/api/instances/inst-1') {
        return jsonResponse({
          id: 'inst-1',
          workspaceId: 'ws',
          kindId: 'test-pack',
          settings: { note: 'hello' },
          profile: { siteUrl: { value: 'https://example.com' } },
          state: { status: 'idle' },
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        });
      }
      if (url === '/api/agents') {
        return jsonResponse({
          kinds: [
            {
              id: 'test-pack',
              settingsSchema: {
                type: 'object',
                properties: { note: { type: 'string' } },
              },
            },
          ],
        });
      }
      return jsonResponse({}, 404);
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('lists runs, changes, and views; run detail shows tool calls, commits, and prompt', async () => {
    const wrapper = mount(InstanceView, {
      props: {
        id: 'inst-1',
        debugViews,
        debugRuns: [
          {
            id: 'run-1',
            outcome: 'done',
            taskId: 'test-pack.sample_task',
            reason: 'picked',
            durationMs: 1200,
          },
        ],
        debugRunDetail: {
          id: 'run-1',
          outcome: 'done',
          taskId: 'test-pack.sample_task',
          reason: 'picked',
          durationMs: 1200,
          toolCalls: [{ name: 'echo', resultSummary: 'ok' }],
          commits: ['abc123'],
          prompt: 'Choice prompt\n\n---\n\nTask prompt',
        },
        debugChanges: [
          {
            id: 'ch-1',
            state: 'observing',
            verdict: { outcome: 'keep' },
            evidence: { summary: 'stable' },
          },
        ],
      },
      global: { plugins: [router] },
      attachTo: document.body,
    });
    await flushPromises();

    await wrapper.get('[data-testid="tab-runs"]').trigger('click');
    expect(wrapper.find('[data-testid="runs-panel"]').exists()).toBe(true);
    expect(wrapper.text()).toContain('done');
    expect(wrapper.get('[data-testid="run-prompt"]').text()).toContain('Task prompt');
    expect(wrapper.findAll('[data-testid="run-tool-call"]')).toHaveLength(1);
    expect(wrapper.findAll('[data-testid="run-commit"]')).toHaveLength(1);

    await wrapper.get('[data-testid="tab-changes"]').trigger('click');
    expect(wrapper.find('[data-testid="changes-panel"]').text()).toContain(
      'observing',
    );
    expect(wrapper.text()).toContain('keep');

    await wrapper.get('[data-testid="tab-views"]').trigger('click');
    expect(wrapper.find('[data-testid="views-panel"]').text()).toContain(
      'Ops dashboard',
    );

    await wrapper.get('[data-testid="tab-profile"]').trigger('click');
    expect(wrapper.find('[data-testid="profile-panel"]').exists()).toBe(true);

    await wrapper.get('[data-testid="tab-settings"]').trigger('click');
    expect(wrapper.find('[data-testid="instance-settings-form"]').exists()).toBe(
      true,
    );

    wrapper.unmount();
  });
});