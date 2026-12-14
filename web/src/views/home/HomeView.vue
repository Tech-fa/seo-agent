<script setup lang="ts">
import { ref } from 'vue';
import { RouterLink } from 'vue-router';
import AddWorkspaceDialog from '../workspaces/AddWorkspaceDialog.vue';
import { useWorkspaces } from '../workspaces/useWorkspaces';
import type { InstanceOverviewCard } from './overview.types';
import { useHomeOverview } from './useHomeOverview';

const props = defineProps<{
  /** @internal Vitest supplies overview without HTTP. */
  debugOverview?: import('./overview.types').HomeOverviewResponse;
}>();

const dialogOpen = ref(false);
const pageError = ref<string | null>(null);
const addDialog = ref<InstanceType<typeof AddWorkspaceDialog> | null>(null);

const { create, refresh: refreshWorkspaces } = useWorkspaces();
const { overview, loading, error, refresh: refreshOverview } = useHomeOverview(
  props.debugOverview,
);

async function onAdd(path: string): Promise<void> {
  pageError.value = null;
  addDialog.value?.setBusy(true);
  addDialog.value?.setError(null);
  try {
    await create(path);
    dialogOpen.value = false;
    addDialog.value?.reset();
    await refreshWorkspaces();
    await refreshOverview();
  } catch (e) {
    const message = e instanceof Error ? e.message : 'Failed to add workspace';
    addDialog.value?.setError(message);
  } finally {
    addDialog.value?.setBusy(false);
  }
}

function stateLine(card: InstanceOverviewCard): string {
  const state = card.state;
  if (state.status === 'running') {
    return `Running · ${state.taskId ?? 'task'}`;
  }
  if (state.status === 'waiting') {
    const detail = state.detail ? ` — ${state.detail}` : '';
    return `Waiting · ${state.reason ?? 'unknown'}${detail}`;
  }
  if (state.status === 'paused') {
    return `Paused${state.pausedBy ? ` (${state.pausedBy})` : ''}`;
  }
  return state.status;
}

function trendSymbol(trend: string): string {
  if (trend === 'up') return '↑';
  if (trend === 'down') return '↓';
  return '→';
}
</script>

<template>
  <section data-testid="home-view">
    <div class="header">
      <h1>Home</h1>
      <button type="button" class="primary" @click="dialogOpen = true">
        Add workspace
      </button>
    </div>
    <p v-if="error || pageError" class="error">{{ error ?? pageError }}</p>
    <p v-else-if="loading" class="muted">Loading…</p>

    <section
      v-for="workspace in overview.workspaces"
      :key="workspace.id"
      class="workspace-block"
    >
      <div class="workspace-head">
        <h2>{{ workspace.name }}</h2>
        <RouterLink :to="{ name: 'workspace', params: { id: workspace.id } }">
          Workspace settings
        </RouterLink>
      </div>
      <p v-if="workspace.instances.length === 0" class="muted">
        No agents on this workspace yet.
      </p>
      <ul v-else class="instances">
        <li v-for="card in workspace.instances" :key="card.id">
          <RouterLink
            :to="{ name: 'instance', params: { id: card.id } }"
            class="instance-card"
            :data-state="card.state.status"
          >
            <div class="row">
              <strong>{{ card.kindId }}</strong>
              <span class="state">{{ stateLine(card) }}</span>
            </div>
            <div class="metrics">
              <span v-if="card.lastPass?.endedAt">
                Last pass: {{ card.lastPass.outcome ?? '—' }}
                <span v-if="card.lastPass.endedAt" class="sub">
                  · {{ card.lastPass.endedAt }}
                </span>
              </span>
              <span v-if="card.nextPassAt" class="sub">
                Next pass: {{ card.nextPassAt }}
              </span>
              <span v-if="card.pendingApprovals">
                Approvals: {{ card.pendingApprovals }}
              </span>
              <span v-if="card.openChanges">
                Open changes: {{ card.openChanges }}
              </span>
            </div>
            <p
              v-if="card.headline"
              class="headline"
              data-testid="instance-headline"
            >
              {{ card.headline.label }}:
              <strong>{{ card.headline.value }}</strong>
              <span :data-trend="card.headline.trend">{{
                trendSymbol(card.headline.trend)
              }}</span>
            </p>
          </RouterLink>
        </li>
      </ul>
    </section>

    <AddWorkspaceDialog ref="addDialog" v-model:open="dialogOpen" @submit="onAdd" />
  </section>
</template>

<style scoped>
.header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
}
button.primary {
  font: inherit;
  border: none;
  border-radius: 6px;
  padding: 0.45rem 0.9rem;
  background: #0369a1;
  color: #fff;
  cursor: pointer;
}
.error {
  color: #b91c1c;
}
.muted {
  color: #64748b;
}
.workspace-block {
  margin-top: 1.5rem;
}
.workspace-head {
  display: flex;
  align-items: baseline;
  gap: 0.75rem;
}
.workspace-head a {
  color: #0369a1;
  text-decoration: none;
  font-size: 0.9rem;
}
.instances {
  list-style: none;
  margin: 0.75rem 0 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}
.instance-card {
  display: block;
  padding: 0.75rem 1rem;
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  text-decoration: none;
  color: inherit;
  background: #fff;
}
.instance-card:hover {
  border-color: #7dd3fc;
}
.row {
  display: flex;
  justify-content: space-between;
  gap: 0.5rem;
}
.state {
  font-size: 0.88rem;
  color: #475569;
}
.metrics {
  margin-top: 0.35rem;
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem 1rem;
  font-size: 0.82rem;
  color: #64748b;
}
.sub {
  color: #94a3b8;
}
.headline {
  margin: 0.4rem 0 0;
  font-size: 0.9rem;
}
.headline [data-trend='up'] {
  color: #15803d;
}
.headline [data-trend='down'] {
  color: #b91c1c;
}
</style>