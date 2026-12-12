<script setup lang="ts">
import ErrorBanner from './components/ErrorBanner.vue';
import ConsoleShell from './components/ConsoleShell.vue';
</script>

<template>
  <div class="app">
    <ErrorBanner />
    <ConsoleShell />
  </div>
</template>

<style scoped>
.app {
  min-height: 100vh;
  font-family:
    system-ui,
    -apple-system,
    sans-serif;
  color: #0f172a;
  background: #f8fafc;
}
</style>