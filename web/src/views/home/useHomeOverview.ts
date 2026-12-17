import { onMounted, onUnmounted, ref } from 'vue';
import type { HomeOverviewResponse, InstanceOverviewCard } from './overview.types';

export function useHomeOverview(debugPayload?: HomeOverviewResponse) {
  const overview = ref<HomeOverviewResponse>(
    debugPayload ?? { workspaces: [] },
  );
  const loading = ref(!debugPayload);
  const error = ref<string | null>(null);

  function mergeInstance(card: InstanceOverviewCard): void {
    for (const workspace of overview.value.workspaces) {
      const index = workspace.instances.findIndex((row) => row.id === card.id);
      if (index >= 0) {
        workspace.instances.splice(index, 1, card);
        return;
      }
    }
  }

  async function refresh(): Promise<void> {
    if (debugPayload) {
      overview.value = debugPayload;
      return;
    }
    loading.value = true;
    error.value = null;
    try {
      const res = await fetch('/api/overview');
      if (!res.ok) {
        throw new Error('Failed to load overview');
      }
      overview.value = (await res.json()) as HomeOverviewResponse;
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Failed to load overview';
    } finally {
      loading.value = false;
    }
  }

  let eventSource: EventSource | null = null;

  function connectStream(): void {
    if (debugPayload) {
      return;
    }
    eventSource?.close();
    eventSource = new EventSource('/api/overview/stream');
    eventSource.addEventListener('instance_updated', (event) => {
      try {
        const data = JSON.parse(event.data) as { instance?: InstanceOverviewCard };
        if (data.instance) {
          mergeInstance(data.instance);
        }
      } catch {
        error.value = 'Malformed overview stream event';
      }
    });
    eventSource.addEventListener('overview_snapshot', (event) => {
      try {
        const data = JSON.parse(event.data) as { workspaces?: HomeOverviewResponse['workspaces'] };
        if (data.workspaces) {
          overview.value = { workspaces: data.workspaces };
        }
      } catch {
        error.value = 'Malformed overview snapshot';
      }
    });
  }

  onMounted(() => {
    if (debugPayload) {
      return;
    }
    void refresh();
    connectStream();
  });

  onUnmounted(() => {
    eventSource?.close();
    eventSource = null;
  });

  return { overview, loading, error, refresh };
}