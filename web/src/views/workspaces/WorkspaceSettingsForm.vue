<script setup lang="ts">
import { ref, watch } from 'vue';
import type { WorkspaceSummary } from './workspace.types';

const props = defineProps<{
  workspace: WorkspaceSummary;
  saving?: boolean;
}>();

const emit = defineEmits<{
  save: [patch: { name: string; publishBranch: string; buildCommand: string }];
  transition: [action: 'pause' | 'resume' | 'archive'];
}>();

const name = ref('');
const publishBranch = ref('');
const buildCommand = ref('');

watch(
  () => props.workspace,
  (ws) => {
    name.value = ws.name;
    publishBranch.value = ws.publishBranch;
    buildCommand.value = ws.buildCommand;
  },
  { immediate: true },
);

function onSave(): void {
  emit('save', {
    name: name.value,
    publishBranch: publishBranch.value,
    buildCommand: buildCommand.value,
  });
}
</script>

<template>
  <section class="settings">
    <h2>Settings</h2>
    <form class="form" @submit.prevent="onSave">
      <label class="field">
        <span>Name</span>
        <input v-model="name" type="text" :disabled="workspace.state === 'archived'" />
      </label>
      <label class="field">
        <span>Publish branch</span>
        <input
          v-model="publishBranch"
          type="text"
          :disabled="!workspace.git || workspace.state === 'archived'"
        />
      </label>
      <label class="field">
        <span>Build command</span>
        <input
          v-model="buildCommand"
          type="text"
          placeholder="Filled by discovery or set manually"
          :disabled="workspace.state === 'archived'"
        />
      </label>
      <button
        type="submit"
        class="primary"
        :disabled="saving || workspace.state === 'archived'"
      >
        Save settings
      </button>
    </form>

    <div class="state-block">
      <h3>State</h3>
      <p class="muted">
        Pausing stops every instance on this workspace from running passes. Archiving keeps
        documents but closes sessions.
      </p>
      <div class="buttons">
        <button
          v-if="workspace.state === 'active'"
          type="button"
          @click="emit('transition', 'pause')"
        >
          Pause
        </button>
        <button
          v-if="workspace.state === 'paused'"
          type="button"
          @click="emit('transition', 'resume')"
        >
          Resume
        </button>
        <button
          v-if="workspace.state !== 'archived'"
          type="button"
          class="danger"
          @click="emit('transition', 'archive')"
        >
          Archive
        </button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.settings {
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
  max-width: 32rem;
}
.form {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}
.field {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
  font-size: 0.9rem;
}
.field input {
  border: 1px solid #cbd5e1;
  border-radius: 6px;
  padding: 0.5rem 0.6rem;
  font: inherit;
}
button {
  font: inherit;
  border-radius: 6px;
  padding: 0.45rem 0.85rem;
  cursor: pointer;
  border: 1px solid #cbd5e1;
  background: #fff;
}
button.primary {
  align-self: flex-start;
  background: #0369a1;
  color: #fff;
  border-color: transparent;
}
button.danger {
  border-color: #fecaca;
  color: #b91c1c;
}
button:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
.state-block {
  border-top: 1px solid #e2e8f0;
  padding-top: 1rem;
}
.muted {
  color: #64748b;
  font-size: 0.9rem;
}
.buttons {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  margin-top: 0.5rem;
}
</style>