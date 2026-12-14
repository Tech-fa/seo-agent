import { flushPromises, mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import AddAgentDialog from './AddAgentDialog.vue';
import type { AgentKindSummary } from '../agents/agent.types';
import type { WorkspaceSummary } from './workspace.types';

const plainWorkspace: WorkspaceSummary = {
  id: 'ws-1',
  path: '/tmp/plain',
  state: 'active',
  git: false,
  gitOrigin: null,
  gitBranch: null,
  name: 'Plain folder',
  publishBranch: '',
  buildCommand: '',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const gitKind: AgentKindSummary = {
  id: 'git-agent',
  name: 'Git agent',
  description: 'Needs git',
  version: '1.0.0',
  enabled: true,
  problems: [],
  requires: { git: true },
  settingsSchema: {
    type: 'object',
    properties: { note: { type: 'string', default: '' } },
  },
  source: 'code',
};

describe('AddAgentDialog (AC-3)', () => {
  it('greys out a git-requiring kind on a plain folder workspace with a reason', async () => {
    const wrapper = mount(AddAgentDialog, {
      props: {
        open: true,
        workspace: plainWorkspace,
        kinds: [gitKind],
        connections: [],
      },
      attachTo: document.body,
    });
    await flushPromises();

    const option = wrapper.get('[data-testid="kind-option-git-agent"]');
    expect((option.element as HTMLOptionElement).disabled).toBe(true);

    const reason = wrapper.get('[data-testid="kind-unavailable-reason"]');
    expect(reason.text()).toContain('git repository with a configured origin');
  });
});