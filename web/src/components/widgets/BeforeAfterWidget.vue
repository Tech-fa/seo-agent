<script setup lang="ts">
import type { ViewWidget } from './viewTypes';

const props = defineProps<{
  widget: ViewWidget;
}>();

const before = String(props.widget.options?.before ?? '—');
const after = String(props.widget.options?.after ?? '—');
const labelBefore = String(props.widget.options?.beforeLabel ?? 'Before');
const labelAfter = String(props.widget.options?.afterLabel ?? 'After');
</script>

<template>
  <div class="split">
    <div class="pane">
      <h4>{{ labelBefore }}</h4>
      <pre>{{ before }}</pre>
    </div>
    <div class="pane">
      <h4>{{ labelAfter }}</h4>
      <pre>{{ after }}</pre>
    </div>
  </div>
</template>

<style scoped>
.split {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.75rem;
}
.pane {
  border: 1px solid #e2e8f0;
  border-radius: 0.35rem;
  padding: 0.5rem;
}
.pane h4 {
  margin: 0 0 0.35rem;
  font-size: 0.85rem;
  color: #475569;
}
pre {
  margin: 0;
  white-space: pre-wrap;
}
</style>