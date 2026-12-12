<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';

interface LogErrorEntry {
  timestamp: string;
  message: string;
  stack?: string;
}

const errors = ref<LogErrorEntry[]>([]);
let timer: ReturnType<typeof setInterval> | undefined;

async function refresh(): Promise<void> {
  try {
    const res = await fetch('/api/logs/errors');
    if (!res.ok) return;
    const body = (await res.json()) as { errors: LogErrorEntry[] };
    errors.value = body.errors ?? [];
  } catch {
    /* API may be offline during local dev startup */
  }
}

onMounted(() => {
  void refresh();
  timer = setInterval(() => void refresh(), 15_000);
});

onUnmounted(() => {
  if (timer) clearInterval(timer);
});
</script>

<template>
  <div v-if="errors.length" class="banner" role="alert">
    <strong>Recent errors</strong>
    <ul>
      <li v-for="(err, i) in errors.slice(0, 3)" :key="i">
        <time>{{ err.timestamp }}</time>
        {{ err.message }}
      </li>
    </ul>
  </div>
</template>

<style scoped>
.banner {
  background: #fef2f2;
  color: #991b1b;
  border-bottom: 1px solid #fecaca;
  padding: 0.5rem 1rem;
  font-size: 0.875rem;
}
.banner ul {
  margin: 0.35rem 0 0;
  padding-left: 1.25rem;
}
time {
  opacity: 0.75;
  margin-right: 0.5rem;
}
</style>