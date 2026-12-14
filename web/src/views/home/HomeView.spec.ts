import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import { router } from '../../router';
import HomeView from './HomeView.vue';
import type { HomeOverviewResponse } from './overview.types';

const debugOverview: HomeOverviewResponse = {
  workspaces: [
    {
      id: 'ws-1',
      name: 'Main',
      state: 'active',
      instances: [
        {
          id: 'i-idle',
          workspaceId: 'ws-1',
          kindId: 'test-pack',
          state: { status: 'idle' },
          nextPassAt: '2026-06-01T12:30:00.000Z',
          pendingApprovals: 2,
          openChanges: 1,
          lastPass: {
            outcome: 'done',
            endedAt: '2026-06-01T12:00:00.000Z',
          },
          headline: { label: 'Test headline', value: '42', trend: 'up' },
        },
        {
          id: 'i-wait',
          workspaceId: 'ws-1',
          kindId: 'test-pack',
          state: {
            status: 'waiting',
            reason: 'login',
            detail: 'Sign in',
          },
          nextPassAt: null,
          pendingApprovals: 0,
          openChanges: 0,
          headline: null,
        },
        {
          id: 'i-run',
          workspaceId: 'ws-1',
          kindId: 'test-pack',
          state: { status: 'running', taskId: 'test-pack.sample_task' },
          nextPassAt: null,
          pendingApprovals: 0,
          openChanges: 0,
          headline: null,
        },
        {
          id: 'i-pause',
          workspaceId: 'ws-1',
          kindId: 'test-pack',
          state: { status: 'paused', pausedBy: 'user' },
          nextPassAt: null,
          pendingApprovals: 0,
          openChanges: 0,
          headline: null,
        },
      ],
    },
  ],
};

describe('HomeView (AC-1)', () => {
  it('renders instance states, passes, counts, and headline trend', () => {
    const wrapper = mount(HomeView, {
      props: { debugOverview },
      global: { plugins: [router] },
      attachTo: document.body,
    });

    const text = wrapper.text();
    expect(text).toContain('Running');
    expect(text).toContain('test-pack.sample_task');
    expect(text).toContain('Waiting');
    expect(text).toContain('login');
    expect(text).toContain('Paused');
    expect(text).toContain('Approvals: 2');
    expect(text).toContain('Open changes: 1');
    expect(text).toContain('Next pass:');

    const headline = wrapper.find('[data-testid="instance-headline"]');
    expect(headline.text()).toContain('Test headline');
    expect(headline.text()).toContain('42');
    expect(headline.find('[data-trend="up"]').exists()).toBe(true);

    wrapper.unmount();
  });
});