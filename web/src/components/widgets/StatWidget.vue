<script setup lang="ts">
import { onMounted, ref } from 'vue';
import type { ViewWidget } from './viewTypes';

const props = defineProps<{
  instanceId: string;
  widget: ViewWidget;
}>();

const value = ref<string>('—');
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
      error.value = 'Could not load stat';
      return;
    }
    const body = (await res.json()) as { rows: Array<Record<string, unknown>> };
    const row = body.rows[0];
  const metric = props.widget.query.metrics?.[0];
    const key = metric?.as ?? metric?.op ?? 'value';
    value.value = row ? String(row[key] ?? '—') : '—';
  } catch {
    error.value = 'Could not load stat';
  }
});
</script>

<template>
  <div>
    <p v-if="error" class="error">{{ error }}</p>
    <p v-else class="stat">{{ value }}</p>
  </div>
</template>

<style scoped>
.stat {
  font-size: 2rem;
  font-weight: 600;
  margin: 0;
}
.error {
  color: #b91c1c;
}
</style>