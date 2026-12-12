import { ref } from 'vue';
import type { ApiErrorBody, WorkspaceSummary } from './workspace.types';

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

export function useWorkspaces() {
  const workspaces = ref<WorkspaceSummary[]>([]);
  const loading = ref(false);
  const error = ref<string | null>(null);

  async function refresh(): Promise<void> {
    loading.value = true;
    error.value = null;
    try {
      const res = await fetch('/api/workspaces');
      if (!res.ok) {
        throw new Error(await parseError(res));
      }
      const body = (await res.json()) as { workspaces: WorkspaceSummary[] };
      workspaces.value = body.workspaces;
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Failed to load workspaces';
    } finally {
      loading.value = false;
    }
  }

  async function create(path: string): Promise<WorkspaceSummary> {
    const res = await fetch('/api/workspaces', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path }),
    });
    if (!res.ok) {
      throw new Error(await parseError(res));
    }
    const created = (await res.json()) as WorkspaceSummary;
    await refresh();
    return created;
  }

  async function updateSettings(
    id: string,
    patch: { name?: string; publishBranch?: string; buildCommand?: string },
  ): Promise<WorkspaceSummary> {
    const res = await fetch(`/api/workspaces/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (!res.ok) {
      throw new Error(await parseError(res));
    }
    return (await res.json()) as WorkspaceSummary;
  }

  async function transition(
    id: string,
    action: 'pause' | 'resume' | 'archive',
  ): Promise<void> {
    const res = await fetch(`/api/workspaces/${id}/${action}`, { method: 'POST' });
    if (!res.ok) {
      throw new Error(await parseError(res));
    }
    await refresh();
  }

  async function fetchOne(id: string): Promise<WorkspaceSummary> {
    const res = await fetch(`/api/workspaces/${id}`);
    if (!res.ok) {
      throw new Error(await parseError(res));
    }
    return (await res.json()) as WorkspaceSummary;
  }

  return {
    workspaces,
    loading,
    error,
    refresh,
    create,
    updateSettings,
    transition,
    fetchOne,
  };
}