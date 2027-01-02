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

  function serve(row: Record<string, unknown>): void {
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (_input: RequestInfo, init?: RequestInit) =>
      init?.method
        ? jsonResponse({})
        : jsonResponse({
            approvals: [
              { id: 'a1', instanceId: 'inst', workspaceId: 'ws', summary: 'S', status: 'pending', ...row },
            ],
          }),
    );
  }

  it('shows the source of each claim and puts claims without one first', async () => {
    serve({
      actionType: REPO_CHANGE_ACTION_TYPE,
      draft: {
        unifiedDiff: '+page',
        claims: [
          { text: 'We did 14 jobs', status: 'sourced', sourceKind: 'project', sourceFrom: '/work', sourceText: '14 jobs done' },
          { text: 'It costs $90', status: 'sourced', sourceKind: 'owner_answer', sourceFrom: 'What does it cost?', sourceText: '$90' },
          { text: 'We won 5 awards', status: 'no_source' },
          { text: 'Open since 1990', status: 'source_mismatch', sourceKind: 'fact', sourceFrom: '/about', sourceText: 'since 1998' },
          { text: 'Fully certified', status: 'not_listed' },
          { text: 'src/reviews.json', status: 'not_checked' },
        ],
      },
    });
    const wrapper = mount(ApprovalsView);
    await flushPromises();
    const claims = wrapper.get('[data-testid="claims-a1"]');
    expect(claims.text()).toContain('4 of 6 have no confirmed source');
    const rows = claims.findAll('li').map((li) => li.text());
    expect(rows[0]).toContain('We won 5 awards');
    expect(rows[0]).toContain('No source.');
    expect(rows[1]).toContain('The source does not say all of this.');
    expect(rows[2]).toContain('The agent did not mention this one.');
    expect(rows[3]).toContain('could not be checked');
    expect(rows[4]).toContain('Project on /work: “14 jobs done”');
    expect(rows[4]).not.toContain('No source');
    expect(rows[5]).toContain('Your answer to “What does it cost?”');
    expect(wrapper.get('[data-testid="diff-a1"]').text()).toBe('+page');
  });

  it('shows no facts section for a change that was not checked', async () => {
    serve({ actionType: REPO_CHANGE_ACTION_TYPE, draft: { unifiedDiff: '+line' } });
    const wrapper = mount(ApprovalsView);
    await flushPromises();
    expect(wrapper.find('[data-testid="claims-a1"]').exists()).toBe(false);
    expect(wrapper.get('[data-testid="approve-a1"]').text()).toBe('Approve');
  });

  it('shows the question form for new-page questions only', async () => {
    serve({ actionType: 'other.action', draft: { questions: ['Which job?'] } });
    const wrapper = mount(ApprovalsView);
    await flushPromises();
    expect(wrapper.find('[data-testid="questions-a1"]').exists()).toBe(false);
    expect(wrapper.get('[data-testid="approve-a1"]').text()).toBe('Approve');
  });

  it('sends answers in the order of the questions, once there is one', async () => {
    serve({
      actionType: 'seo.newPageQuestion',
      draft: { questions: ['Which job?', 'Which price?'], improvePage: '/about' },
    });
    const wrapper = mount(ApprovalsView);
    await flushPromises();
    expect(wrapper.get('[data-testid="questions-a1"]').text()).toContain('improving /about');
    const send = wrapper.get('[data-testid="approve-a1"]');
    expect(send.text()).toBe('Send answers');
    expect(send.attributes('disabled')).toBeDefined();
    await wrapper.get('[data-testid="answer-a1-1"]').setValue('$90');
    expect(send.attributes('disabled')).toBeUndefined();
    await send.trigger('click');
    await flushPromises();
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')!;
    expect(post[0]).toBe('/api/approvals/a1/approve');
    expect(JSON.parse(String(post[1].body))).toEqual({
      draftPatch: { answers: ['', '$90'] },
    });
  });

  it.each([
    ['send-again', true],
    ['not-again', false],
  ])('asks about an email that may have been sent: %s', async (button, sendAgain) => {
    serve({
      actionType: 'seo.outreach',
      status: 'maybe_sent',
      draft: { to: 'a@example.com', subject: 'Hello', body: 'Text', contactKind: 'first' },
    });
    const wrapper = mount(ApprovalsView);
    await flushPromises();
    expect(wrapper.get('[data-testid="maybe-sent-a1"]').text()).toContain('may have been sent');
    expect(wrapper.text()).toContain('a@example.com');
    expect(wrapper.find('[data-testid="approve-a1"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="reject-a1"]').exists()).toBe(false);

    await wrapper.get(`[data-testid="${button}-a1"]`).trigger('click');
    await flushPromises();

    const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')!;
    expect(post[0]).toBe('/api/approvals/a1/maybe-sent');
    expect(JSON.parse(String(post[1].body))).toEqual({ sendAgain });
  });

  it('says that the check can miss facts, also when it found none', async () => {
    for (const claims of [[], [{ text: 'A', status: 'sourced', sourceKind: 'site', sourceFrom: '/', sourceText: 'A' }]]) {
      serve({ actionType: REPO_CHANGE_ACTION_TYPE, draft: { unifiedDiff: '+page', claims } });
      const wrapper = mount(ApprovalsView);
      await flushPromises();
      expect(wrapper.get('[data-testid="claims-a1"]').text()).toContain('It can miss some');
    }
  });

  it('keeps typed answers when another approval is handled', async () => {
    const row = { instanceId: 'inst', workspaceId: 'ws', summary: 'S', status: 'pending' };
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (_input: RequestInfo, init?: RequestInit) =>
      init?.method
        ? jsonResponse({})
        : jsonResponse({
            approvals: [
              { ...row, id: 'q1', actionType: 'seo.newPageQuestion', draft: { questions: ['Which job?'] } },
              { ...row, id: 'r1', actionType: REPO_CHANGE_ACTION_TYPE, draft: { unifiedDiff: '+line' } },
            ],
          }),
    );
    const wrapper = mount(ApprovalsView);
    await flushPromises();
    await wrapper.get('[data-testid="answer-q1-0"]').setValue('The bakery');
    await wrapper.get('[data-testid="reject-r1"]').trigger('click');
    await flushPromises();
    const box = wrapper.get('[data-testid="answer-q1-0"]').element as HTMLTextAreaElement;
    expect(box.value).toBe('The bakery');
  });
});
