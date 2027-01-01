<script setup lang="ts">
import { RouterLink, RouterView } from 'vue-router';
</script>

<template>
  <div class="shell">
    <nav class="nav">
      <RouterLink to="/">Home</RouterLink>
      <RouterLink to="/agents">Agents</RouterLink>
      <RouterLink to="/tasks">Tasks</RouterLink>
      <RouterLink to="/approvals">Approvals</RouterLink>
      <RouterLink to="/settings">Settings</RouterLink>
    </nav>
    <main class="main">
      <RouterView />
    </main>
  </div>
</template>

<style scoped>
.shell {
  display: grid;
  grid-template-columns: 11rem 1fr;
  min-height: calc(100vh - 2rem);
}
.nav {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  padding: 1rem;
  background: #fff;
  border-right: 1px solid #e2e8f0;
}
.nav a {
  color: #334155;
  text-decoration: none;
  padding: 0.35rem 0.5rem;
  border-radius: 6px;
}
.nav a.router-link-active {
  background: #e0f2fe;
  color: #0369a1;
}
.main {
  /* A wide child, such as a diff, scrolls inside the page instead of widening it. */
  min-width: 0;
  padding: 1.25rem 1.5rem;
}
</style>