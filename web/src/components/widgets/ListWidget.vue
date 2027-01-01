<script setup lang="ts">
import { onMounted, ref } from 'vue';
import type { ViewWidget } from './viewTypes';

const props = defineProps<{
  instanceId: string;
  widget: ViewWidget;
}>();

const items = ref<Array<Record<string, unknown>>>([]);
const labelField = ref('id');
const error = ref<string | null>(null);
const loaded = ref(false);

onMounted(async () => {
  labelField.value = String(props.widget.options?.labelField ?? 'id');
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
      error.value = 'Could not load list';
      return;
    }
    const body = (await res.json()) as { rows: Array<Record<string, unknown>> };
    items.value = body.rows ?? [];
    loaded.value = true;
  } catch {
    error.value = 'Could not load list';
  }
});
</script>

<template>
  <div>
    <p v-if="error" class="error">{{ error }}</p>
    <p v-else-if="loaded && !items.length && widget.options?.emptyText" class="muted">
      {{ widget.options.emptyText }}
    </p>
    <ul v-else>
      <li v-for="(item, index) in items" :key="index">
        {{ item[labelField] }}
      </li>
    </ul>
  </div>
</template>

<style scoped>
.error {
  color: #b91c1c;
}
.muted {
  color: #64748b;
}
</style>