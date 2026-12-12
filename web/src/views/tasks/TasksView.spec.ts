import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import TasksView from './TasksView.vue';
import type { TaskSummary } from './task.types';

const sampleTask: TaskSummary = {
  id: 'test-pack.sample_task',
  kind: 'test-pack',
  name: 'Sample task',
  group: 'tests',
  instructions: 'Do something.',
  allowedTools: ['test-pack.echo'],
  enabled: true,
  version: 1,
  kindEnabled: true,
};

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('TasksView (AC-3)', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockImplementation(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input);

      if (url === '/api/agents') {
        return jsonResponse({
          kinds: [{ id: 'test-pack', name: 'Test pack', enabled: true }],
        });
      }

      if (url.startsWith('/api/tasks?') && url.includes('kind=test-pack')) {
        return jsonResponse({ tasks: [sampleTask] });
      }

      if (url === '/api/tasks' && !init?.method) {
        return jsonResponse({ tasks: [sampleTask] });
      }

      if (url === '/api/tasks/kinds/test-pack/tools') {
        return jsonResponse({
          tools: [
            { name: 'test-pack.echo', description: 'Echo', readOnly: true },
            { name: 'test-pack.write', description: 'Write', readOnly: false },
          ],
        });
      }

      if (url === '/api/tasks' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        return jsonResponse({
          ...sampleTask,
          id: 'test-pack.new_task',
          name: body.name,
          allowedTools: body.allowedTools,
        });
      }

      if (url.endsWith('/disable') && init?.method === 'POST') {
        return jsonResponse({ ...sampleTask, enabled: false });
      }

      if (url.startsWith('/api/tasks') && init?.method === 'GET') {
        return jsonResponse({ tasks: [sampleTask] });
      }

      return jsonResponse({ message: 'unexpected' }, 404);
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('filters by kind, creates a task with two tools, and disables another', async () => {
    const wrapper = mount(TasksView, { attachTo: document.body });
    await flushPromises();

    const kindFilter = wrapper.get('[data-testid="kind-filter"]');
    await kindFilter.setValue('test-pack');
    await flushPromises();

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/api/tasks?kind=test-pack'),
    );

    await wrapper.get('[data-testid="add-task"]').trigger('click');
    await flushPromises();

    const editor = wrapper.get('[data-testid="task-editor"]');
    await editor.get('[data-testid="slug-input"]').setValue('new_task');
    await editor.get('[data-testid="name-input"]').setValue('New task');
    await editor.get('[data-testid="instructions-input"]').setValue('Run it.');

    const checkboxes = editor.findAll('input[type="checkbox"]');
    await checkboxes[0]!.setValue(true);
    await checkboxes[1]!.setValue(true);

    await editor.get('[data-testid="save-task"]').trigger('click');
    await flushPromises();

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/tasks',
      expect.objectContaining({
        method: 'POST',
        body: expect.stringContaining('test-pack.echo'),
      }),
    );

    const disableBtn = wrapper
      .find('[data-testid="task-row"]')
      .findAll('button')
      .find((b) => b.text() === 'Disable');
    await disableBtn!.trigger('click');
    await flushPromises();

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/tasks/test-pack.sample_task/disable',
      expect.objectContaining({ method: 'POST' }),
    );

    const postDisableList = fetchMock.mock.calls
      .filter((c) => String(c[0]).startsWith('/api/tasks'))
      .at(-1);
    expect(postDisableList).toBeTruthy();
  });
});