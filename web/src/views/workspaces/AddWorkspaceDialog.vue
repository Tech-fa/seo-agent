<script setup lang="ts">
import { ref } from 'vue';

const open = defineModel<boolean>('open', { default: false });

const emit = defineEmits<{
  submit: [path: string];
}>();

const path = ref('');
const busy = ref(false);
const localError = ref<string | null>(null);

function close(): void {
  open.value = false;
  path.value = '';
  localError.value = null;
}

function onSubmit(): void {
  const trimmed = path.value.trim();
  if (!trimmed) {
    localError.value = 'Paste the absolute folder path.';
    return;
  }
  localError.value = null;
  emit('submit', trimmed);
}

defineExpose({
  setBusy(value: boolean) {
    busy.value = value;
  },
  setError(message: string | null) {
    localError.value = message;
  },
  reset() {
    path.value = '';
    localError.value = null;
    busy.value = false;
  },
});
</script>

<template>
  <dialog v-if="open" class="dialog-backdrop" @click.self="close">
    <form class="dialog" @submit.prevent="onSubmit">
      <h2>Add workspace</h2>
      <p class="hint">Paste the absolute path to a local folder or git repo.</p>
      <label class="field">
        <span>Path</span>
        <input v-model="path" type="text" autocomplete="off" :disabled="busy" />
      </label>
      <p v-if="localError" class="error">{{ localError }}</p>
      <div class="actions">
        <button type="button" class="ghost" :disabled="busy" @click="close">Cancel</button>
        <button type="submit" class="primary" :disabled="busy">Add</button>
      </div>
    </form>
  </dialog>
</template>

<style scoped>
.dialog-backdrop {
  position: fixed;
  inset: 0;
  margin: 0;
  border: none;
  padding: 0;
  width: 100%;
  max-width: none;
  height: 100%;
  max-height: none;
  background: rgb(15 23 42 / 0.45);
  display: grid;
  place-items: center;
  z-index: 40;
}
.dialog {
  width: min(28rem, calc(100vw - 2rem));
  background: #fff;
  border-radius: 10px;
  padding: 1.25rem 1.35rem;
  box-shadow: 0 16px 40px rgb(15 23 42 / 0.18);
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}
.hint {
  margin: 0;
  color: #64748b;
  font-size: 0.92rem;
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
.error {
  margin: 0;
  color: #b91c1c;
  font-size: 0.88rem;
}
.actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.5rem;
  margin-top: 0.25rem;
}
button {
  font: inherit;
  border-radius: 6px;
  padding: 0.45rem 0.85rem;
  cursor: pointer;
  border: 1px solid transparent;
}
button.primary {
  background: #0369a1;
  color: #fff;
}
button.ghost {
  background: #fff;
  border-color: #cbd5e1;
  color: #334155;
}
button:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
</style>