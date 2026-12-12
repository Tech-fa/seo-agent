import { ref } from 'vue';
import type { ConnectionSummary } from './connection.types';

export function useConnections() {
  const connections = ref<ConnectionSummary[]>([]);
  const loading = ref(false);
  const error = ref<string | null>(null);
  const actionLoading = ref<string | null>(null);

  async function load(): Promise<void> {
    loading.value = true;
    error.value = null;
    try {
      const res = await fetch('/api/connections');
      if (!res.ok) {
        const body = (await res.json()) as { message?: string };
        throw new Error(body.message ?? 'Failed to load connections');
      }
      const data = (await res.json()) as { connections: ConnectionSummary[] };
      connections.value = data.connections;
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Failed to load connections';
    } finally {
      loading.value = false;
    }
  }

  async function connect(provider: string): Promise<void> {
    actionLoading.value = provider;
    error.value = null;
    try {
      const endpoint =
        connections.value.find((c) => c.provider === provider)?.status ===
        'reconnect_needed'
          ? 'reconnect'
          : 'connect';
      const res = await fetch(`/api/connections/${provider}/${endpoint}`, {
        method: 'POST',
      });
      if (!res.ok) {
        const body = (await res.json()) as { message?: string };
        throw new Error(body.message ?? 'Connect failed');
      }
      const data = (await res.json()) as { authorizationUrl: string };
      window.open(data.authorizationUrl, '_blank', 'noopener,noreferrer');
      await load();
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Connect failed';
    } finally {
      actionLoading.value = null;
    }
  }

  async function disconnect(provider: string): Promise<void> {
    actionLoading.value = provider;
    error.value = null;
    try {
      const res = await fetch(`/api/connections/${provider}/disconnect`, {
        method: 'POST',
      });
      if (!res.ok) {
        const body = (await res.json()) as { message?: string };
        throw new Error(body.message ?? 'Disconnect failed');
      }
      await load();
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Disconnect failed';
    } finally {
      actionLoading.value = null;
    }
  }

  return {
    connections,
    loading,
    error,
    actionLoading,
    load,
    connect,
    disconnect,
  };
}