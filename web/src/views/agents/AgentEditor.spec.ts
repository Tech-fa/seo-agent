import { flushPromises, mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import AgentEditor from './AgentEditor.vue';

const shareableTools = [
  { name: 'git.propose', description: 'Propose', readOnly: false },
  { name: 'profile.read', description: 'Profile', readOnly: true },
];

describe('AgentEditor (AC-4)', () => {
  it('sends create payload with role, one task and two tools', async () => {
    const wrapper = mount(AgentEditor, {
      props: {
        open: true,
        mode: 'create',
        shareableTools,
      },
    });

    await wrapper.find('[data-testid="kind-id-input"]').setValue('docs-bot');
    await wrapper.find('[data-testid="name-input"]').setValue('Docs bot');
    await wrapper.find('[data-testid="description-input"]').setValue('Keeps docs');
    await wrapper.find('[data-testid="role-input"]').setValue('You sync docs.');
    await wrapper.find('[data-testid="task-slug-input"]').setValue('sync');
    await wrapper.find('[data-testid="task-name-input"]').setValue('Sync');
    await wrapper
      .find('[data-testid="task-instructions-input"]')
      .setValue('Update readme.');

    const checkboxes = wrapper.findAll('[data-testid="tool-picker"] input');
    await checkboxes[0]!.setValue(true);
    await checkboxes[1]!.setValue(true);

    await wrapper.find('form').trigger('submit');
    await flushPromises();

    expect(wrapper.emitted('save')?.[0]?.[0]).toEqual({
      id: 'docs-bot',
      name: 'Docs bot',
      description: 'Keeps docs',
      rolePrompt: 'You sync docs.',
      requiresGit: false,
      tasks: [
        {
          slug: 'sync',
          name: 'Sync',
          instructions: 'Update readme.',
          allowedTools: ['git.propose', 'profile.read'],
        },
      ],
    });
  });
});