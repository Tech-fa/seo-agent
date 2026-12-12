<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';
import TaskEditorDialog from './TaskEditorDialog.vue';
import TaskList from './TaskList.vue';
import type { KindToolOption, TaskSummary } from './task.types';
import { useTasks } from './useTasks';

const {
  tasks,
  kinds,
  kindFilter,
  groupFilter,
  groups,
  loading,
  error,
  refreshKinds,
  refresh,
  fetchKindTools,
  createTask,
  patchTask,
  duplicateTask,
  setEnabled,
} = useTasks();

const editorOpen = ref(false);
const editorMode = ref<'add' | 'edit'>('add');
const editingTask = ref<TaskSummary | null>(null);
const kindTools = ref<KindToolOption[]>([]);
const dialogError = ref<string | null>(null);

onMounted(async () => {
  await refreshKinds();
  await refresh();
});

watch(kindFilter, () => {
  void refresh();
});

watch(groupFilter, () => {
  void refresh();
});

async function openAdd(): Promise<void> {
  editorMode.value = 'add';
  editingTask.value = null;
  dialogError.value = null;
  const kind = kindFilter.value || kinds.value[0]?.id;
  if (kind) {
    kindTools.value = await fetchKindTools(kind);
  }
  editorOpen.value = true;
}

async function openEdit(task: TaskSummary): Promise<void> {
  editorMode.value = 'edit';
  editingTask.value = task;
  dialogError.value = null;
  kindTools.value = await fetchKindTools(task.kind);
  editorOpen.value = true;
}

async function handleSave(payload: {
  kind?: string;
  slug?: string;
  name: string;
  group?: string;
  instructions: string;
  doneLooksLike?: string;
  allowedTools: string[];
}): Promise<void> {
  dialogError.value = null;
  try {
    if (editorMode.value === 'add') {
      await createTask({
        kind: payload.kind!,
        slug: payload.slug!,
        name: payload.name,
        group: payload.group,
        instructions: payload.instructions,
        doneLooksLike: payload.doneLooksLike,
        allowedTools: payload.allowedTools,
      });
    } else if (editingTask.value) {
      await patchTask(editingTask.value.id, {
        name: payload.name,
        group: payload.group,
        instructions: payload.instructions,
        doneLooksLike: payload.doneLooksLike,
        allowedTools: payload.allowedTools,
      });
    }
    editorOpen.value = false;
  } catch (e) {
    dialogError.value =
      e instanceof Error ? e.message : 'Failed to save task';
  }
}

async function handleDuplicate(task: TaskSummary): Promise<void> {
  await duplicateTask(task.id);
}

async function handleToggle(task: TaskSummary): Promise<void> {
  await setEnabled(task.id, !task.enabled);
}
</script>

<template>
  <section>
    <div class="header">
      <h1>Tasks</h1>
      <button type="button" class="primary" data-testid="add-task" @click="openAdd">
        Add task
      </button>
    </div>
    <p class="muted">Every task for every agent kind, in one catalog.</p>

    <div class="filters">
      <label>
        <span>Kind</span>
        <select v-model="kindFilter" data-testid="kind-filter">
          <option value="">All kinds</option>
          <option v-for="k in kinds" :key="k.id" :value="k.id">
            {{ k.name }}
          </option>
        </select>
      </label>
      <label>
        <span>Group</span>
        <select v-model="groupFilter" data-testid="group-filter">
          <option value="">All groups</option>
          <option v-for="g in groups" :key="g" :value="g">{{ g }}</option>
        </select>
      </label>
    </div>

    <p v-if="error" class="error">{{ error }}</p>

    <TaskList
      :tasks="tasks"
      :loading="loading"
      @edit="openEdit"
      @duplicate="handleDuplicate"
      @toggle-enabled="handleToggle"
    />

    <TaskEditorDialog
      :open="editorOpen"
      :mode="editorMode"
      :kinds="kinds"
      :kind-tools="kindTools"
      :initial="editingTask"
      @close="editorOpen = false"
      @save="handleSave"
    />
    <p v-if="dialogError" class="error">{{ dialogError }}</p>
  </section>
</template>

<style scoped>
.header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
}
h1 {
  margin: 0;
}
.muted {
  color: #64748b;
}
.filters {
  display: flex;
  flex-wrap: wrap;
  gap: 1rem;
  margin: 1rem 0;
}
label {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  font-size: 0.9rem;
}
select {
  font: inherit;
  min-width: 10rem;
  border: 1px solid #cbd5e1;
  border-radius: 6px;
  padding: 0.35rem 0.5rem;
}
button.primary {
  font: inherit;
  border: none;
  border-radius: 6px;
  padding: 0.45rem 0.9rem;
  background: #0369a1;
  color: #fff;
  cursor: pointer;
}
.error {
  color: #b91c1c;
}
</style>