import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Connections from './Connections.vue';
import type { ConnectionSummary } from './connection.types';

const missingConn: ConnectionSummary = {
  provider: 'google',
  status: 'missing',
  requiredScopes: ['scope-a', 'gmail.send'],
  grantedScopes: [],
  usingPacks: ['test-pack'],
};

const connectedConn: ConnectionSummary = {
  ...missingConn,
  status: 'connected',
  grantedScopes: ['scope-a', 'gmail.send'],
};

const reconnectConn: ConnectionSummary = {
  ...connectedConn,
  status: 'reconnect_needed',
  requiredScopes: ['scope-a', 'scope-c', 'gmail.send'],
  grantedScopes: ['scope-a', 'gmail.send'],
};

function jsonResponse(data: unknown): Response {
  return new Response(JSON.stringify(data), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Connections settings (AC-5)', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('open', vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  async function mountWith(connections: ConnectionSummary[]) {
    fetchMock.mockImplementation(async () => jsonResponse({ connections }));
    const wrapper = mount(Connections);
    await flushPromises();
    return wrapper;
  }

  it('shows missing, connected, and reconnect-needed states with scopes, packs, and buttons', async () => {
    for (const conn of [missingConn, connectedConn, reconnectConn]) {
      const wrapper = await mountWith([conn]);
      const text = wrapper.text();
      expect(text).toContain(conn.provider);
      expect(text).toContain(
        conn.status === 'connected'
          ? 'Connected'
          : conn.status === 'reconnect_needed'
            ? 'Reconnect needed'
            : 'Not connected',
      );
      for (const scope of conn.requiredScopes) {
        expect(text).toContain(scope);
      }
      for (const pack of conn.usingPacks) {
        expect(text).toContain(pack);
      }
      const label =
        conn.status === 'connected'
          ? 'Disconnect'
          : conn.status === 'reconnect_needed'
            ? 'Reconnect'
            : 'Connect';
      expect(wrapper.get('button').text()).toBe(label);
      wrapper.unmount();
    }
  });
});