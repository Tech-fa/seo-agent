<script setup lang="ts">
import { RouterLink } from 'vue-router';
import type { WorkspaceSummary } from './workspace.types';

defineProps<{
  workspaces: WorkspaceSummary[];
  loading?: boolean;
}>();

defineEmits<{
  add: [];
}>();

function stateLabel(state: WorkspaceSummary['state']): string {
  return state;
}
</script>

<template>
  <div class="list-wrap">
    <div class="toolbar">
      <p class="muted">Folders and repos agents can work on.</p>
      <button type="button" class="primary" @click="$emit('add')">Add workspace</button>
    </div>

    <p v-if="loading" class="muted">Loading…</p>
    <p v-else-if="workspaces.length === 0" class="muted">No workspaces yet.</p>

    <ul v-else class="list">
      <li v-for="ws in workspaces" :key="ws.id">
        <RouterLink :to="{ name: 'workspace', params: { id: ws.id } }" class="card">
          <div class="title-row">
            <strong>{{ ws.name }}</strong>
            <span class="badge" :data-state="ws.state">{{ stateLabel(ws.state) }}</span>
          </div>
          <p class="path">{{ ws.path }}</p>
          <p v-if="ws.git" class="meta">
            Git: {{ ws.gitBranch ?? '—' }}
            <span v-if="ws.gitOrigin"> · {{ ws.gitOrigin }}</span>
          </p>
          <p v-else class="meta">Not a git work tree</p>
        </RouterLink>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.list-wrap {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}
.toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
}
.muted {
  margin: 0;
  color: #64748b;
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
.list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 0.65rem;
}
.card {
  display: block;
  padding: 0.85rem 1rem;
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  text-decoration: none;
  color: inherit;
  background: #fff;
}
.card:hover {
  border-color: #7dd3fc;
  background: #f0f9ff;
}
.title-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
}
.path {
  margin: 0.35rem 0 0;
  font-size: 0.88rem;
  color: #475569;
  word-break: break-all;
}
.meta {
  margin: 0.35rem 0 0;
  font-size: 0.82rem;
  color: #64748b;
}
.badge {
  font-size: 0.75rem;
  text-transform: capitalize;
  padding: 0.15rem 0.45rem;
  border-radius: 999px;
  background: #e2e8f0;
  color: #334155;
}
.badge[data-state='paused'] {
  background: #fef3c7;
  color: #92400e;
}
.badge[data-state='archived'] {
  background: #f1f5f9;
  color: #64748b;
}
</style>