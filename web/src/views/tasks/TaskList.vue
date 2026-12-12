<script setup lang="ts">
import type { TaskSummary } from './task.types';

defineProps<{
  tasks: TaskSummary[];
  loading?: boolean;
}>();

const emit = defineEmits<{
  edit: [task: TaskSummary];
  duplicate: [task: TaskSummary];
  toggleEnabled: [task: TaskSummary];
}>();
</script>

<template>
  <div class="list-wrap">
    <p v-if="loading" class="muted">Loading…</p>
    <p v-else-if="tasks.length === 0" class="muted">No tasks match the filters.</p>

    <ul v-else class="list">
      <li
        v-for="task in tasks"
        :key="task.id"
        class="row"
        :class="{ disabled: !task.kindEnabled, mutedRow: !task.enabled }"
        data-testid="task-row"
        :data-task-id="task.id"
      >
        <div class="meta">
          <strong>{{ task.name }}</strong>
          <span class="id">{{ task.id }}</span>
          <span v-if="task.group" class="badge">{{ task.group }}</span>
          <span v-if="!task.kindEnabled" class="badge warn">Kind disabled</span>
          <span v-if="task.unavailable" class="badge warn">Unavailable tools</span>
          <span v-if="!task.enabled" class="badge">Disabled</span>
        </div>
        <div class="actions">
          <button type="button" @click="emit('edit', task)">Edit</button>
          <button type="button" @click="emit('duplicate', task)">Duplicate</button>
          <button
            type="button"
            @click="emit('toggleEnabled', task)"
          >
            {{ task.enabled ? 'Disable' : 'Enable' }}
          </button>
        </div>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.muted {
  color: #64748b;
}
.list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 0.65rem;
}
.row {
  display: flex;
  justify-content: space-between;
  gap: 1rem;
  padding: 0.75rem 0.9rem;
  background: #fff;
  border: 1px solid #e2e8f0;
  border-radius: 8px;
}
.row.disabled {
  opacity: 0.55;
}
.row.mutedRow {
  background: #f8fafc;
}
.meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.35rem 0.5rem;
}
.id {
  font-size: 0.85rem;
  color: #64748b;
}
.badge {
  font-size: 0.75rem;
  padding: 0.1rem 0.45rem;
  border-radius: 999px;
  background: #e2e8f0;
  color: #475569;
}
.badge.warn {
  background: #fef3c7;
  color: #92400e;
}
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem;
}
button {
  font: inherit;
  border: 1px solid #cbd5e1;
  background: #fff;
  border-radius: 6px;
  padding: 0.35rem 0.6rem;
  cursor: pointer;
}
</style>