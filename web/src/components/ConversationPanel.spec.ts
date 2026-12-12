import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import ConversationPanel, {
  type TranscriptEntry,
} from './ConversationPanel.vue';

describe('ConversationPanel (AC-3)', () => {
  it('renders transcript kinds and strips script from markdown', () => {
    const entries: TranscriptEntry[] = [
      {
        id: 'e1',
        runId: 'r1',
        recordedAt: '2026-01-01T00:00:00.000Z',
        update: {
          sessionUpdate: 'agent_message_chunk',
          content: { type: 'text', text: 'Hello <script>alert(1)</script>' },
        },
      },
      {
        id: 'e2',
        runId: 'r1',
        recordedAt: '2026-01-01T00:00:01.000Z',
        update: {
          sessionUpdate: 'plan',
          content: { type: 'text', text: 'Step 1: audit' },
        },
      },
      {
        id: 'e3',
        runId: 'r1',
        recordedAt: '2026-01-01T00:00:02.000Z',
        update: {
          sessionUpdate: 'tool_call',
          toolCall: { title: 'store.read', toolCallId: 'tc1', kind: 'read' },
        },
      },
    ];

    const wrapper = mount(ConversationPanel, {
      props: { instanceId: 'inst-1', debugEntries: entries },
      attachTo: document.body,
    });

    const items = wrapper.findAll('[data-kind]');
    expect(items).toHaveLength(3);
    expect(items[0]?.attributes('data-kind')).toBe('agent_message_chunk');
    expect(items[1]?.attributes('data-kind')).toBe('plan');
    expect(items[2]?.attributes('data-kind')).toBe('tool_call');

    const html = items[0]?.find('.markdown').html() ?? '';
    expect(html.toLowerCase()).not.toContain('<script');

    expect(items[1]?.text()).toContain('plan');
    expect(items[1]?.text()).toContain('Step 1: audit');

    expect(items[2]?.text()).toContain('tool_call');
    expect(items[2]?.find('summary').text()).toContain('store.read');
  });
});