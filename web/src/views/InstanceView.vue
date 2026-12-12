<script setup lang="ts">
import ConversationPanel from '../components/ConversationPanel.vue';

defineProps<{ id: string }>();
</script>

<template>
  <section>
    <h1>Instance</h1>
    <ConversationPanel :instance-id="id" />
  </section>
</template>

<style scoped>
.muted {
  color: #64748b;
}
</style>