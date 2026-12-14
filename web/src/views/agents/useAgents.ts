import { ref } from 'vue';
import type { AgentKindSummary, ApiErrorBody } from './agent.types';

async function parseError(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as ApiErrorBody;
    if (body.message) {
      return body.message;
    }
  } catch {
    /* ignore */
  }
  return res.statusText || 'Request failed';
}

export function useAgents() {
  const kinds = ref<AgentKindSummary[]>([]);
  const loading = ref(false);
  const error = ref<string | null>(null);

  async function refresh(): Promise<void> {
    loading.value = true;
    error.value = null;
    try {
      const res = await fetch('/api/agents');
      if (!res.ok) {
        throw new Error(await parseError(res));
      }
      const body = (await res.json()) as { kinds: AgentKindSummary[] };
      kinds.value = body.kinds;
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Failed to load agent kinds';
    } finally {
      loading.value = false;
    }
  }

  async function setEnabled(kindId: string, enabled: boolean): Promise<AgentKindSummary> {
    const res = await fetch(`/api/agents/${encodeURIComponent(kindId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled }),
    });
    if (!res.ok) {
      throw new Error(await parseError(res));
    }
    const updated = (await res.json()) as AgentKindSummary;
    kinds.value = kinds.value.map((k) => (k.id === kindId ? updated : k));
    return updated;
  }

  return {
    kinds,
    loading,
    error,
    refresh,
    setEnabled,
  };
}