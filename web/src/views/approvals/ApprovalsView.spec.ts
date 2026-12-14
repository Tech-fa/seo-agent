import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ApprovalsView from './ApprovalsView.vue';
import { MAIL_SEND_ACTION_TYPE, REPO_CHANGE_ACTION_TYPE } from './approval-types';

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('ApprovalsView (AC-3)', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('lists two instances, edits mail body on approve, and rejects diff with note', async () => {
    const mailId = 'mail-1';
    const repoId = 'repo-1';

    fetchMock.mockImplementation(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/approvals' && !init?.method) {
        return jsonResponse({
          approvals: [
            {
              id: mailId,
              instanceId: 'inst-mail',
              workspaceId: 'ws',
              actionType: MAIL_SEND_ACTION_TYPE,
              summary: 'Outreach email',
              status: 'pending',
              draft: {
                to: 'a@example.com',
                subject: 'Hello',
                body: 'Original body',
                contactKind: 'first',
              },
            },
            {
              id: repoId,
              instanceId: 'inst-repo',
              workspaceId: 'ws',
              actionType: REPO_CHANGE_ACTION_TYPE,
              summary: 'README tweak',
              status: 'pending',
              draft: { unifiedDiff: '+line' },
            },
          ],
        });
      }
      if (url === `/api/approvals/${mailId}/approve` && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as {
          draftPatch: { body: string };
        };
        expect(body.draftPatch.body).toBe('Edited body');
        return jsonResponse({ id: mailId, status: 'approved' });
      }
      if (url === `/api/approvals/${repoId}/reject` && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as { note: string };
        expect(body.note).toBe('Too risky');
        return jsonResponse({ id: repoId, status: 'rejected' });
      }
      if (url === '/api/approvals') {
        return jsonResponse({ approvals: [] });
      }
      return jsonResponse({}, 404);
    });

    const wrapper = mount(ApprovalsView, { attachTo: document.body });
    await flushPromises();

    expect(wrapper.text()).toContain('inst-mail');
    expect(wrapper.text()).toContain('inst-repo');

    const mailBody = wrapper.get(`[data-testid="mail-body-${mailId}"]`);
    await mailBody.setValue('Edited body');
    await wrapper.get(`[data-testid="approve-${mailId}"]`).trigger('click');
    await flushPromises();

    await wrapper.get(`[data-testid="reject-note-${repoId}"]`).setValue('Too risky');
    await wrapper.get(`[data-testid="reject-${repoId}"]`).trigger('click');
    await flushPromises();

    expect(fetchMock).toHaveBeenCalledWith(
      `/api/approvals/${mailId}/approve`,
      expect.objectContaining({ method: 'POST' }),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/approvals/${repoId}/reject`,
      expect.objectContaining({ method: 'POST' }),
    );
  });
});