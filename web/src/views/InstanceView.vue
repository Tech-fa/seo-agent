<script setup lang="ts">
defineProps<{ id: string }>();
</script>

<template>
  <section>
    <h1>Instance</h1>
    <p class="muted">ID: {{ id }}</p>
  </section>
</template>

<style scoped>
.muted {
  color: #64748b;
}
</style>