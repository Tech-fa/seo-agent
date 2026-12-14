<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import { useAgents } from './agents/useAgents';
import AddAgentDialog from './workspaces/AddAgentDialog.vue';
import WorkspaceSettingsForm from './workspaces/WorkspaceSettingsForm.vue';
import { useInstances } from './workspaces/useInstances';
import { useWorkspaces } from './workspaces/useWorkspaces';
import type { WorkspaceSummary } from './workspaces/workspace.types';
import { useConnections } from './settings/useConnections';

const props = defineProps<{ id: string }>();

const workspace = ref<WorkspaceSummary | null>(null);
const loadError = ref<string | null>(null);
const actionError = ref<string | null>(null);
const saving = ref(false);
const addOpen = ref(false);
const addBusy = ref(false);
const addDialog = ref<InstanceType<typeof AddAgentDialog> | null>(null);

const { fetchOne, updateSettings, transition } = useWorkspaces();
const { kinds, refresh: refreshKinds } = useAgents();
const { connections, refresh: refreshConnections } = useConnections();
const {
  instances,
  loading: instancesLoading,
  listForWorkspace,
  create: createInstance,
} = useInstances();

const assignedKindIds = computed(() => new Set(instances.value.map((i) => i.kindId)));

const addableKinds = computed(() =>
  kinds.value.filter((k) => !assignedKindIds.value.has(k.id)),
);

async function load(): Promise<void> {
  loadError.value = null;
  try {
    workspace.value = await fetchOne(props.id);
    await listForWorkspace(props.id);
  } catch (e) {
    loadError.value = e instanceof Error ? e.message : 'Workspace not found';
    workspace.value = null;
  }
}

onMounted(async () => {
  await Promise.all([refreshKinds(), refreshConnections()]);
  await load();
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

async function onCreateAgent(payload: {
  kindId: string;
  settings: Record<string, unknown>;
}): Promise<void> {
  if (!workspace.value) {
    return;
  }
  addBusy.value = true;
  addDialog.value?.setError(null);
  try {
    await createInstance(workspace.value.id, payload.kindId, payload.settings);
    addOpen.value = false;
    await listForWorkspace(workspace.value.id);
  } catch (e) {
    addDialog.value?.setError(
      e instanceof Error ? e.message : 'Could not create instance',
    );
  } finally {
    addBusy.value = false;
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

      <section class="instances">
        <header>
          <h2>Agents on this workspace</h2>
          <button
            type="button"
            data-testid="add-agent"
            :disabled="addableKinds.length === 0"
            @click="addOpen = true"
          >
            Add agent
          </button>
        </header>
        <p v-if="instancesLoading" class="muted">Loading instances…</p>
        <ul v-else-if="instances.length" class="instance-list">
          <li v-for="instance in instances" :key="instance.id">
            <RouterLink :to="`/instances/${instance.id}`">
              {{ instance.kindId }}
            </RouterLink>
            <span class="state">{{ instance.state.status }}</span>
          </li>
        </ul>
        <p v-else class="muted">No agents assigned yet.</p>
      </section>

      <AddAgentDialog
        ref="addDialog"
        v-model:open="addOpen"
        :workspace="workspace"
        :kinds="addableKinds"
        :connections="connections"
        :busy="addBusy"
        @create="onCreateAgent"
      />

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
.instances {
  margin: 1.5rem 0;
  padding: 1rem 0;
  border-top: 1px solid #e2e8f0;
}
.instances header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
}
.instance-list {
  list-style: none;
  padding: 0;
  margin: 0.75rem 0 0;
}
.instance-list li {
  display: flex;
  gap: 0.75rem;
  padding: 0.35rem 0;
}
.state {
  color: #64748b;
  font-size: 0.875rem;
}
</style>