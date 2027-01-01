<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from 'vue';
import WidgetRenderer from './widgets/WidgetRenderer.vue';
import type { ViewDocument } from './widgets/viewTypes';

const props = defineProps<{
  instanceId: string;
  /** @internal Vitest supplies views without HTTP. */
  debugViews?: ViewDocument[];
}>();

const views = ref<ViewDocument[]>([]);
const loadError = ref<string | null>(null);
const selectedId = ref<string | null>(null);

async function loadViews(): Promise<void> {
  if (props.debugViews) {
    views.value = props.debugViews;
    selectedId.value = views.value[0]?.id ?? null;
    return;
  }
  loadError.value = null;
  const res = await fetch(`/api/instances/${props.instanceId}/views`);
  if (!res.ok) {
    loadError.value = 'Could not load views';
    return;
  }
  const body = (await res.json()) as { views: ViewDocument[] };
  views.value = body.views ?? [];
  if (!selectedId.value && views.value[0]) {
    selectedId.value = views.value[0].id;
  }
}

function applyStreamPayload(data: Record<string, unknown>): void {
  if (data.type !== 'view.updated') {
    return;
  }
  const view = data.view as ViewDocument | undefined;
  if (!view?.id) {
    return;
  }
  const index = views.value.findIndex((entry) => entry.id === view.id);
  if (index >= 0) {
    views.value.splice(index, 1, view);
  } else {
    views.value.push(view);
  }
  selectedId.value = view.id;
}

let eventSource: EventSource | null = null;

function connectStream(): void {
  if (props.debugViews) {
    return;
  }
  eventSource?.close();
  eventSource = new EventSource(`/api/instances/${props.instanceId}/stream`);
  const handler = (event: MessageEvent) => {
    try {
      const data = JSON.parse(event.data) as Record<string, unknown>;
      applyStreamPayload(data);
    } catch {
      loadError.value = 'Malformed view stream event';
    }
  };
  eventSource.addEventListener('view.updated', handler);
  eventSource.onmessage = handler;
}

onMounted(() => {
  void loadViews();
  connectStream();
});

watch(
  () => props.instanceId,
  () => {
    void loadViews();
    connectStream();
  },
);

onUnmounted(() => {
  eventSource?.close();
  eventSource = null;
});

defineExpose({ applyStreamPayload });
</script>

<template>
  <section class="views-panel">
    <h2>Views</h2>
    <p v-if="loadError" class="error">{{ loadError }}</p>
    <div v-else class="layout">
      <ul class="view-list">
        <li
          v-for="view in views"
          :key="view.id"
          :class="{ active: view.id === selectedId }"
        >
          <button type="button" @click="selectedId = view.id">
            {{ view.title }}
          </button>
        </li>
      </ul>
      <article
        v-for="view in views"
        v-show="view.id === selectedId"
        :key="`${view.id}-body`"
        class="view-body"
      >
        <h3>{{ view.title }}</h3>
        <p v-if="view.description" class="muted">{{ view.description }}</p>
        <section
          v-for="(widget, index) in view.widgets"
          :key="`${view.id}-w-${index}`"
          class="widget"
        >
          <h4 v-if="widget.title">{{ widget.title }}</h4>
          <WidgetRenderer :instance-id="instanceId" :widget="widget" />
        </section>
      </article>
    </div>
  </section>
</template>

<style scoped>
.views-panel {
  margin-top: 1.5rem;
}
.layout {
  display: grid;
  grid-template-columns: 12rem minmax(0, 1fr);
  gap: 1rem;
}
.view-list {
  list-style: none;
  padding: 0;
  margin: 0;
}
.view-list li button {
  width: 100%;
  text-align: left;
  border: 1px solid #e2e8f0;
  background: #fff;
  padding: 0.4rem 0.5rem;
  border-radius: 0.35rem;
  cursor: pointer;
}
.view-list li.active button {
  border-color: #2563eb;
  background: #eff6ff;
}
.widget {
  margin-top: 1rem;
}
.muted {
  color: #64748b;
}
.error {
  color: #b91c1c;
}
</style>