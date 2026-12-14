import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AgentsView from './AgentsView.vue';

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('AgentsView (AC-1)', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockImplementation(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/agents' && !init?.method) {
        return jsonResponse({
          kinds: [
            {
              id: 'test-pack',
              name: 'Test pack',
              description: 'Contract test pack',
              version: '1.0.0',
              enabled: true,
              problems: [],
              requires: { git: true },
              source: 'code',
            },
            {
              id: 'no-schema',
              name: 'No schema',
              description: 'Invalid pack',
              version: '0',
              enabled: false,
              problems: ['tools[0]: inputSchema is required'],
              requires: {},
              source: 'code',
            },
          ],
        });
      }
      if (url === '/api/agents/test-pack' && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body)) as { enabled: boolean };
        return jsonResponse({
          id: 'test-pack',
          name: 'Test pack',
          description: 'Contract test pack',
          version: '1.0.0',
          enabled: body.enabled,
          problems: [],
          requires: { git: true },
          source: 'code',
        });
      }
      return jsonResponse({ message: 'unexpected' }, 404);
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('lists valid and invalid kinds and disables the test pack via PATCH', async () => {
    const wrapper = mount(AgentsView, { attachTo: document.body });
    await flushPromises();

    const rows = wrapper.findAll('[data-testid^="kind-row-"]');
    expect(rows).toHaveLength(2);

    const invalidProblems = wrapper.find('[data-testid="kind-problems"]');
    expect(invalidProblems.text()).toContain('inputSchema');

    const toggle = wrapper.get('[data-testid="enabled-test-pack"]');
    expect((toggle.element as HTMLInputElement).checked).toBe(true);
    await toggle.setValue(false);
    await flushPromises();

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/agents/test-pack',
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({ enabled: false }),
      }),
    );
    expect((toggle.element as HTMLInputElement).checked).toBe(false);
  });
});