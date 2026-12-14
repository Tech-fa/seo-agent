import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { router } from './router';
import App from './App.vue';
import { stubEventSource } from './test/event-source-mock';

const navTargets = [
  { path: '/', label: 'Home' },
  { path: '/agents', label: 'Agents' },
  { path: '/tasks', label: 'Tasks' },
  { path: '/approvals', label: 'Approvals' },
  { path: '/settings', label: 'Settings' },
];

describe('App navigation (AC-3, FR-UI-04)', () => {
  beforeEach(() => {
    stubEventSource();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo) => {
        const url = String(input);
        const ok = (data: unknown) =>
          new Response(JSON.stringify(data), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        if (url === '/api/overview') {
          return ok({ workspaces: [] });
        }
        if (url === '/api/agents') {
          return ok({ kinds: [] });
        }
        if (url === '/api/tasks') {
          return ok({ tasks: [] });
        }
        if (url === '/api/approvals') {
          return ok({ approvals: [] });
        }
        if (url.startsWith('/api/connections') || url.startsWith('/api/mail')) {
          return ok({});
        }
        if (url.startsWith('/api/workspaces')) {
          return ok({ workspaces: [] });
        }
        return ok({});
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('exposes tasks, approvals, agents and settings from every shell route', async () => {
    for (const target of navTargets) {
      await router.push(target.path);
      await router.isReady();
      const wrapper = mount(App, {
        global: { plugins: [router] },
        attachTo: document.body,
      });

      for (const link of navTargets) {
        expect(wrapper.text()).toContain(link.label);
      }

      wrapper.unmount();
    }
  });
});