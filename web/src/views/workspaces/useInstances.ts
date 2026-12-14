import { ref } from 'vue';
import type { ApiErrorBody } from '../agents/agent.types';
import type { InstanceSummary } from './instance.types';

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

export function useInstances() {
  const instances = ref<InstanceSummary[]>([]);
  const loading = ref(false);
  const error = ref<string | null>(null);

  async function listForWorkspace(workspaceId: string): Promise<void> {
    loading.value = true;
    error.value = null;
    try {
      const res = await fetch(
        `/api/instances?workspaceId=${encodeURIComponent(workspaceId)}`,
      );
      if (!res.ok) {
        throw new Error(await parseError(res));
      }
      const body = (await res.json()) as { instances: InstanceSummary[] };
      instances.value = body.instances;
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Failed to load instances';
    } finally {
      loading.value = false;
    }
  }

  async function create(
    workspaceId: string,
    kind: string,
    settings: Record<string, unknown>,
  ): Promise<InstanceSummary> {
    const res = await fetch('/api/instances', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspaceId, kind, settings }),
    });
    if (!res.ok) {
      throw new Error(await parseError(res));
    }
    return (await res.json()) as InstanceSummary;
  }

  async function patchSettings(
    instanceId: string,
    settings: Record<string, unknown>,
  ): Promise<InstanceSummary> {
    const res = await fetch(`/api/instances/${encodeURIComponent(instanceId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ settings }),
    });
    if (!res.ok) {
      throw new Error(await parseError(res));
    }
    return (await res.json()) as InstanceSummary;
  }

  async function resume(instanceId: string): Promise<InstanceSummary> {
    const res = await fetch(
      `/api/instances/${encodeURIComponent(instanceId)}/resume`,
      { method: 'POST' },
    );
    if (!res.ok) {
      throw new Error(await parseError(res));
    }
    return (await res.json()) as InstanceSummary;
  }

  async function patchProfile(
    instanceId: string,
    profile: Record<string, unknown>,
  ): Promise<InstanceSummary> {
    const res = await fetch(
      `/api/instances/${encodeURIComponent(instanceId)}/profile`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ profile }),
      },
    );
    if (!res.ok) {
      throw new Error(await parseError(res));
    }
    return (await res.json()) as InstanceSummary;
  }

  async function fetchOne(instanceId: string): Promise<InstanceSummary> {
    const res = await fetch(`/api/instances/${encodeURIComponent(instanceId)}`);
    if (!res.ok) {
      throw new Error(await parseError(res));
    }
    return (await res.json()) as InstanceSummary;
  }

  return {
    instances,
    loading,
    error,
    listForWorkspace,
    create,
    patchSettings,
    fetchOne,
    patchProfile,
    resume,
  };
}