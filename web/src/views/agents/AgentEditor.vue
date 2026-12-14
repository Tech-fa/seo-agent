<script setup lang="ts">
import { computed, ref, watch } from 'vue';

export interface ShareableTool {
  name: string;
  description: string;
  readOnly: boolean;
}

export interface TaskDraft {
  slug: string;
  name: string;
  instructions: string;
  allowedTools: string[];
}

export interface AgentEditorPayload {
  id: string;
  name: string;
  description: string;
  rolePrompt: string;
  requiresGit: boolean;
  tasks: TaskDraft[];
}

const props = defineProps<{
  open: boolean;
  mode: 'create' | 'edit';
  shareableTools: ShareableTool[];
  initial?: AgentEditorPayload | null;
}>();

const emit = defineEmits<{
  close: [];
  save: [payload: AgentEditorPayload];
}>();

const kindId = ref('');
const name = ref('');
const description = ref('');
const rolePrompt = ref('');
const requiresGit = ref(false);
const taskSlug = ref('');
const taskName = ref('');
const taskInstructions = ref('');
const selectedTools = ref<string[]>([]);

const title = computed(() =>
  props.mode === 'create' ? 'New agent' : 'Edit agent',
);

watch(
  () => props.open,
  (isOpen) => {
    if (!isOpen) {
      return;
    }
    if (props.mode === 'edit' && props.initial) {
      kindId.value = props.initial.id;
      name.value = props.initial.name;
      description.value = props.initial.description;
      rolePrompt.value = props.initial.rolePrompt;
      requiresGit.value = props.initial.requiresGit;
      const task = props.initial.tasks[0];
      taskSlug.value = task?.slug ?? 'main';
      taskName.value = task?.name ?? '';
      taskInstructions.value = task?.instructions ?? '';
      selectedTools.value = [...(task?.allowedTools ?? [])];
    } else {
      kindId.value = '';
      name.value = '';
      description.value = '';
      rolePrompt.value = '';
      requiresGit.value = false;
      taskSlug.value = 'main';
      taskName.value = '';
      taskInstructions.value = '';
      selectedTools.value = [];
    }
  },
);

function toggleTool(toolName: string): void {
  if (selectedTools.value.includes(toolName)) {
    selectedTools.value = selectedTools.value.filter((t) => t !== toolName);
  } else {
    selectedTools.value = [...selectedTools.value, toolName];
  }
}

function submit(): void {
  const id = props.mode === 'edit' ? props.initial!.id : kindId.value.trim();
  emit('save', {
    id,
    name: name.value,
    description: description.value,
    rolePrompt: rolePrompt.value,
    requiresGit: requiresGit.value,
    tasks: [
      {
        slug: taskSlug.value.trim(),
        name: taskName.value,
        instructions: taskInstructions.value,
        allowedTools: selectedTools.value,
      },
    ],
  });
}
</script>

<template>
  <dialog v-if="open" open class="dialog" data-testid="agent-editor">
    <form @submit.prevent="submit">
      <h2>{{ title }}</h2>

      <label v-if="mode === 'create'" class="field">
        <span>Kind id</span>
        <input v-model="kindId" required data-testid="kind-id-input" />
      </label>

      <label class="field">
        <span>Name</span>
        <input v-model="name" required data-testid="name-input" />
      </label>

      <label class="field">
        <span>Description</span>
        <input v-model="description" data-testid="description-input" />
      </label>

      <label class="field">
        <span>Role prompt</span>
        <textarea
          v-model="rolePrompt"
          rows="4"
          required
          data-testid="role-input"
        />
      </label>

      <label class="field checkbox">
        <input v-model="requiresGit" type="checkbox" data-testid="requires-git" />
        <span>Requires git repository</span>
      </label>

      <fieldset>
        <legend>Task</legend>
        <label class="field">
          <span>Slug</span>
          <input v-model="taskSlug" required data-testid="task-slug-input" />
        </label>
        <label class="field">
          <span>Task name</span>
          <input v-model="taskName" required data-testid="task-name-input" />
        </label>
        <label class="field">
          <span>Instructions</span>
          <textarea
            v-model="taskInstructions"
            rows="4"
            required
            data-testid="task-instructions-input"
          />
        </label>
      </fieldset>

      <div class="tools" data-testid="tool-picker">
        <h3>Tools</h3>
        <label
          v-for="tool in shareableTools"
          :key="tool.name"
          class="tool"
        >
          <input
            type="checkbox"
            :checked="selectedTools.includes(tool.name)"
            @change="toggleTool(tool.name)"
          />
          <span>{{ tool.name }}</span>
        </label>
      </div>

      <div class="actions">
        <button type="button" @click="emit('close')">Cancel</button>
        <button type="submit" data-testid="save-agent">Save</button>
      </div>
    </form>
  </dialog>
</template>

<style scoped>
.dialog {
  max-width: 36rem;
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  padding: 1rem;
}
.field {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  margin-bottom: 0.75rem;
}
.field.checkbox {
  flex-direction: row;
  align-items: center;
  gap: 0.5rem;
}
.tools {
  margin: 1rem 0;
}
.tool {
  display: block;
  margin: 0.25rem 0;
}
.actions {
  display: flex;
  gap: 0.5rem;
  justify-content: flex-end;
}
</style>