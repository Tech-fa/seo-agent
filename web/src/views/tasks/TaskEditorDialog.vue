<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { KindToolOption, TaskSummary } from './task.types';

const props = defineProps<{
  open: boolean;
  mode: 'add' | 'edit';
  kinds: { id: string; name: string }[];
  kindTools: KindToolOption[];
  initial?: TaskSummary | null;
}>();

const emit = defineEmits<{
  close: [];
  save: [
    payload: {
      kind?: string;
      slug?: string;
      name: string;
      group?: string;
      instructions: string;
      doneLooksLike?: string;
      allowedTools: string[];
    },
  ];
}>();

const kindId = ref('');
const slug = ref('');
const name = ref('');
const group = ref('');
const instructions = ref('');
const doneLooksLike = ref('');
const selectedTools = ref<string[]>([]);

const title = computed(() =>
  props.mode === 'add' ? 'Add task' : 'Edit task',
);

watch(
  () => props.open,
  (isOpen) => {
    if (!isOpen) {
      return;
    }
    if (props.mode === 'edit' && props.initial) {
      kindId.value = props.initial.kind;
      slug.value = '';
      name.value = props.initial.name;
      group.value = props.initial.group ?? '';
      instructions.value = props.initial.instructions;
      doneLooksLike.value = props.initial.doneLooksLike ?? '';
      selectedTools.value = [...(props.initial.allowedTools ?? [])];
    } else {
      kindId.value = props.kinds[0]?.id ?? '';
      slug.value = '';
      name.value = '';
      group.value = '';
      instructions.value = '';
      doneLooksLike.value = '';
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
  emit('save', {
    kind: props.mode === 'add' ? kindId.value : undefined,
    slug: props.mode === 'add' ? slug.value : undefined,
    name: name.value,
    group: group.value || undefined,
    instructions: instructions.value,
    doneLooksLike: doneLooksLike.value || undefined,
    allowedTools: selectedTools.value,
  });
}
</script>

<template>
  <dialog v-if="open" open class="dialog" data-testid="task-editor">
    <form @submit.prevent="submit">
      <h2>{{ title }}</h2>

      <label v-if="mode === 'add'" class="field">
        <span>Agent kind</span>
        <select v-model="kindId" data-testid="kind-select">
          <option v-for="k in kinds" :key="k.id" :value="k.id">
            {{ k.name }}
          </option>
        </select>
      </label>

      <label v-if="mode === 'add'" class="field">
        <span>Slug</span>
        <input v-model="slug" required data-testid="slug-input" />
      </label>

      <label class="field">
        <span>Name</span>
        <input v-model="name" required data-testid="name-input" />
      </label>

      <label class="field">
        <span>Group</span>
        <input v-model="group" data-testid="group-input" />
      </label>

      <label class="field">
        <span>Instructions</span>
        <textarea
          v-model="instructions"
          rows="6"
          required
          data-testid="instructions-input"
        />
      </label>

      <label class="field">
        <span>Done looks like</span>
        <textarea v-model="doneLooksLike" rows="3" />
      </label>

      <fieldset class="tools" data-testid="tool-picker">
        <legend>Allowed tools</legend>
        <label
          v-for="tool in kindTools"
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
      </fieldset>

      <div class="actions">
        <button type="button" @click="emit('close')">Cancel</button>
        <button type="submit" class="primary" data-testid="save-task">Save</button>
      </div>
    </form>
  </dialog>
</template>

<style scoped>
.dialog {
  border: none;
  border-radius: 10px;
  padding: 0;
  max-width: 36rem;
  width: calc(100% - 2rem);
  box-shadow: 0 12px 40px rgba(15, 23, 42, 0.18);
}
form {
  padding: 1.1rem 1.25rem 1.25rem;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}
h2 {
  margin: 0 0 0.25rem;
  font-size: 1.15rem;
}
.field {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  font-size: 0.9rem;
}
input,
textarea,
select {
  font: inherit;
  border: 1px solid #cbd5e1;
  border-radius: 6px;
  padding: 0.4rem 0.5rem;
}
.tools {
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  padding: 0.5rem 0.75rem;
}
.tool {
  display: flex;
  gap: 0.4rem;
  font-size: 0.9rem;
}
.actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.5rem;
  margin-top: 0.25rem;
}
button {
  font: inherit;
  border: 1px solid #cbd5e1;
  background: #fff;
  border-radius: 6px;
  padding: 0.4rem 0.75rem;
  cursor: pointer;
}
button.primary {
  border-color: #0369a1;
  background: #0369a1;
  color: #fff;
}
</style>