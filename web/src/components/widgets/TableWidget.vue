<script setup lang="ts">
import { onMounted, ref } from 'vue';
import type { ViewWidget } from './viewTypes';

const props = defineProps<{
  instanceId: string;
  widget: ViewWidget;
}>();

const rows = ref<Array<Record<string, unknown>>>([]);
const columns = ref<string[]>([]);
const error = ref<string | null>(null);

onMounted(async () => {
  if (!props.widget.query) {
    return;
  }
  try {
    const res = await fetch(`/api/instances/${props.instanceId}/views/query`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: props.widget.query }),
    });
    if (!res.ok) {
      error.value = 'Could not load table';
      return;
    }
    const body = (await res.json()) as { rows: Array<Record<string, unknown>> };
    rows.value = body.rows ?? [];
    const chosen = props.widget.options?.columns;
    columns.value = Array.isArray(chosen) && chosen.length > 0
      ? chosen.map(String)
      : [...new Set(rows.value.flatMap((row) => Object.keys(row)))];
  } catch {
    error.value = 'Could not load table';
  }
});
</script>

<template>
  <div class="table-wrap">
    <p v-if="error" class="error">{{ error }}</p>
    <table v-else-if="rows.length" class="data-table">
      <thead>
        <tr>
          <th v-for="column in columns" :key="column">{{ column }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="(row, index) in rows" :key="index">
          <td v-for="column in columns" :key="column">
            {{ row[column] }}
          </td>
        </tr>
      </tbody>
    </table>
    <p v-else class="muted">No rows</p>
  </div>
</template>

<style scoped>
.table-wrap {
  overflow-x: auto;
}
.data-table {
  width: 100%;
  border-collapse: collapse;
}
.data-table th,
.data-table td {
  border: 1px solid #e2e8f0;
  padding: 0.35rem 0.5rem;
  text-align: left;
  vertical-align: top;
  white-space: pre-wrap;
  overflow-wrap: break-word;
}
.error {
  color: #b91c1c;
}
.muted {
  color: #64748b;
}
</style>