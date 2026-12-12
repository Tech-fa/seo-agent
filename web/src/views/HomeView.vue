<script setup lang="ts">
import { onMounted, ref } from 'vue';
import AddWorkspaceDialog from './workspaces/AddWorkspaceDialog.vue';
import WorkspaceList from './workspaces/WorkspaceList.vue';
import { useWorkspaces } from './workspaces/useWorkspaces';

const dialogOpen = ref(false);
const pageError = ref<string | null>(null);
const addDialog = ref<InstanceType<typeof AddWorkspaceDialog> | null>(null);

const { workspaces, loading, error, refresh, create } = useWorkspaces();

onMounted(() => {
  void refresh();
});

async function onAdd(path: string): Promise<void> {
  pageError.value = null;
  addDialog.value?.setBusy(true);
  addDialog.value?.setError(null);
  try {
    await create(path);
    dialogOpen.value = false;
    addDialog.value?.reset();
  } catch (e) {
    const message = e instanceof Error ? e.message : 'Failed to add workspace';
    addDialog.value?.setError(message);
  } finally {
    addDialog.value?.setBusy(false);
  }
}
</script>

<template>
  <section>
    <h1>Workspaces</h1>
    <p v-if="error || pageError" class="error">{{ error ?? pageError }}</p>
    <WorkspaceList
      :workspaces="workspaces"
      :loading="loading"
      @add="dialogOpen = true"
    />
    <AddWorkspaceDialog ref="addDialog" v-model:open="dialogOpen" @submit="onAdd" />
  </section>
</template>

<style scoped>
.error {
  color: #b91c1c;
  margin: 0 0 1rem;
}
</style>