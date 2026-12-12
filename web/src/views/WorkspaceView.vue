<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import WorkspaceSettingsForm from './workspaces/WorkspaceSettingsForm.vue';
import { useWorkspaces } from './workspaces/useWorkspaces';
import type { WorkspaceSummary } from './workspaces/workspace.types';

const props = defineProps<{ id: string }>();

const workspace = ref<WorkspaceSummary | null>(null);
const loadError = ref<string | null>(null);
const actionError = ref<string | null>(null);
const saving = ref(false);

const { fetchOne, updateSettings, transition } = useWorkspaces();

async function load(): Promise<void> {
  loadError.value = null;
  try {
    workspace.value = await fetchOne(props.id);
  } catch (e) {
    loadError.value = e instanceof Error ? e.message : 'Workspace not found';
    workspace.value = null;
  }
}

onMounted(() => {
  void load();
});

watch(
  () => props.id,
  () => {
    void load();
  },
);

async function onSave(patch: {
  name: string;
  publishBranch: string;
  buildCommand: string;
}): Promise<void> {
  if (!workspace.value) {
    return;
  }
  saving.value = true;
  actionError.value = null;
  try {
    workspace.value = await updateSettings(workspace.value.id, patch);
  } catch (e) {
    actionError.value = e instanceof Error ? e.message : 'Save failed';
  } finally {
    saving.value = false;
  }
}

async function onTransition(action: 'pause' | 'resume' | 'archive'): Promise<void> {
  if (!workspace.value) {
    return;
  }
  actionError.value = null;
  try {
    await transition(workspace.value.id, action);
    await load();
  } catch (e) {
    actionError.value = e instanceof Error ? e.message : 'Action failed';
  }
}
</script>

<template>
  <section>
    <p class="back">
      <RouterLink to="/">← Workspaces</RouterLink>
    </p>
    <template v-if="workspace">
      <h1>{{ workspace.name }}</h1>
      <p class="path">{{ workspace.path }}</p>
      <p v-if="workspace.git" class="meta">
        Branch <strong>{{ workspace.gitBranch }}</strong>
        <span v-if="workspace.gitOrigin"> · {{ workspace.gitOrigin }}</span>
      </p>
      <p v-if="actionError" class="error">{{ actionError }}</p>
      <WorkspaceSettingsForm
        :workspace="workspace"
        :saving="saving"
        @save="onSave"
        @transition="onTransition"
      />
    </template>
    <p v-else-if="loadError" class="error">{{ loadError }}</p>
    <p v-else class="muted">Loading…</p>
  </section>
</template>

<style scoped>
.back a {
  color: #0369a1;
  text-decoration: none;
}
.path {
  color: #475569;
  word-break: break-all;
}
.meta {
  color: #64748b;
}
.error {
  color: #b91c1c;
}
.muted {
  color: #64748b;
}
</style>