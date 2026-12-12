import { computed, ref } from 'vue';
import type {
  AgentKindOption,
  ApiErrorBody,
  KindToolOption,
  TaskSummary,
} from './task.types';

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

export function useTasks() {
  const tasks = ref<TaskSummary[]>([]);
  const kinds = ref<AgentKindOption[]>([]);
  const kindFilter = ref('');
  const groupFilter = ref('');
  const loading = ref(false);
  const error = ref<string | null>(null);

  const groups = computed(() => {
    const set = new Set<string>();
    for (const task of tasks.value) {
      if (task.group) {
        set.add(task.group);
      }
    }
    return [...set].sort();
  });

  async function refreshKinds(): Promise<void> {
    const res = await fetch('/api/agents');
    if (!res.ok) {
      throw new Error(await parseError(res));
    }
    const body = (await res.json()) as { kinds: AgentKindOption[] };
    kinds.value = body.kinds;
  }

  async function refresh(): Promise<void> {
    loading.value = true;
    error.value = null;
    try {
      const params = new URLSearchParams();
      if (kindFilter.value) {
        params.set('kind', kindFilter.value);
      }
      if (groupFilter.value) {
        params.set('group', groupFilter.value);
      }
      const qs = params.toString();
      const res = await fetch(`/api/tasks${qs ? `?${qs}` : ''}`);
      if (!res.ok) {
        throw new Error(await parseError(res));
      }
      const body = (await res.json()) as { tasks: TaskSummary[] };
      tasks.value = body.tasks;
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Failed to load tasks';
    } finally {
      loading.value = false;
    }
  }

  async function fetchKindTools(kindId: string): Promise<KindToolOption[]> {
    const res = await fetch(`/api/tasks/kinds/${encodeURIComponent(kindId)}/tools`);
    if (!res.ok) {
      throw new Error(await parseError(res));
    }
    const body = (await res.json()) as { tools: KindToolOption[] };
    return body.tools;
  }

  async function createTask(payload: {
    kind: string;
    slug: string;
    name: string;
    group?: string;
    instructions: string;
    doneLooksLike?: string;
    allowedTools: string[];
    enabled?: boolean;
  }): Promise<TaskSummary> {
    const res = await fetch('/api/tasks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      throw new Error(await parseError(res));
    }
    const created = (await res.json()) as TaskSummary;
    await refresh();
    return created;
  }

  async function patchTask(
    id: string,
    patch: Partial<TaskSummary>,
  ): Promise<void> {
    const res = await fetch(`/api/tasks/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (!res.ok) {
      throw new Error(await parseError(res));
    }
    await refresh();
  }

  async function duplicateTask(id: string): Promise<void> {
    const res = await fetch(`/api/tasks/${encodeURIComponent(id)}/duplicate`, {
      method: 'POST',
    });
    if (!res.ok) {
      throw new Error(await parseError(res));
    }
    await refresh();
  }

  async function setEnabled(id: string, enabled: boolean): Promise<void> {
    const path = enabled ? 'enable' : 'disable';
    const res = await fetch(
      `/api/tasks/${encodeURIComponent(id)}/${path}`,
      { method: 'POST' },
    );
    if (!res.ok) {
      throw new Error(await parseError(res));
    }
    await refresh();
  }

  return {
    tasks,
    kinds,
    kindFilter,
    groupFilter,
    groups,
    loading,
    error,
    refreshKinds,
    refresh,
    fetchKindTools,
    createTask,
    patchTask,
    duplicateTask,
    setEnabled,
  };
}