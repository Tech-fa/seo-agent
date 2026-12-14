<script setup lang="ts">
import BarChartWidget from './BarChartWidget.vue';
import BeforeAfterWidget from './BeforeAfterWidget.vue';
import LineChartWidget from './LineChartWidget.vue';
import ListWidget from './ListWidget.vue';
import MarkdownWidget from './MarkdownWidget.vue';
import StatWidget from './StatWidget.vue';
import TableWidget from './TableWidget.vue';
import type { ViewWidget } from './viewTypes';

defineProps<{
  instanceId: string;
  widget: ViewWidget;
}>();
</script>

<template>
  <component
    :is="
      widget.type === 'table'
        ? TableWidget
        : widget.type === 'line'
          ? LineChartWidget
          : widget.type === 'bar'
            ? BarChartWidget
            : widget.type === 'beforeAfter'
              ? BeforeAfterWidget
              : widget.type === 'list'
                ? ListWidget
                : widget.type === 'markdown'
                  ? MarkdownWidget
                  : widget.type === 'stat'
                    ? StatWidget
                    : 'div'
    "
    :instance-id="instanceId"
    :widget="widget"
    :content="String(widget.options?.content ?? '')"
  />
</template>