<script setup lang="ts">
import {
  Chart,
  LineController,
  LineElement,
  PointElement,
  LinearScale,
  CategoryScale,
  Tooltip,
  Legend,
} from 'chart.js';
import { onMounted, onUnmounted, ref } from 'vue';
import type { ViewWidget } from './viewTypes';

Chart.register(
  LineController,
  LineElement,
  PointElement,
  LinearScale,
  CategoryScale,
  Tooltip,
  Legend,
);

const props = defineProps<{
  instanceId: string;
  widget: ViewWidget;
}>();

const canvasRef = ref<HTMLCanvasElement | null>(null);
let chart: Chart | null = null;
const error = ref<string | null>(null);

onMounted(async () => {
  if (!props.widget.query || !canvasRef.value) {
    return;
  }
  try {
    const res = await fetch(`/api/instances/${props.instanceId}/views/query`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: props.widget.query }),
    });
    if (!res.ok) {
      error.value = 'Could not load chart';
      return;
    }
    const body = (await res.json()) as { rows: Array<Record<string, unknown>> };
    const groupBy = props.widget.query.groupBy ?? 'x';
    const metric = props.widget.query.metrics?.[0];
    const valueKey = metric?.as ?? metric?.op ?? 'y';
    const labels = body.rows.map((row) => String(row[groupBy] ?? ''));
    const values = body.rows.map((row) => Number(row[valueKey] ?? 0));

    chart = new Chart(canvasRef.value, {
      type: 'line',
      data: {
        labels,
        datasets: [
          {
            label: props.widget.title ?? 'Series',
            data: values,
            borderColor: '#2563eb',
            backgroundColor: 'rgba(37, 99, 235, 0.15)',
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
      },
    });
  } catch {
    error.value = 'Could not load chart';
  }
});

onUnmounted(() => {
  chart?.destroy();
});
</script>

<template>
  <div class="chart-wrap">
    <p v-if="error" class="error">{{ error }}</p>
    <canvas v-else ref="canvasRef" />
  </div>
</template>

<style scoped>
.chart-wrap {
  position: relative;
  height: 220px;
}
.error {
  color: #b91c1c;
}
</style>