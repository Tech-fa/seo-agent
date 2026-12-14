<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import SchemaForm from '../../components/SchemaForm.vue';
import { missingKindRequirements } from '../../lib/kind-requirements';
import type { AgentKindSummary } from '../agents/agent.types';
import type { ConnectionSummary } from '../settings/connection.types';
import type { WorkspaceSummary } from './workspace.types';

const props = defineProps<{
  open: boolean;
  workspace: WorkspaceSummary;
  kinds: AgentKindSummary[];
  connections: ConnectionSummary[];
  busy?: boolean;
}>();

const emit = defineEmits<{
  'update:open': [value: boolean];
  create: [payload: { kindId: string; settings: Record<string, unknown> }];
}>();

const selectedKindId = ref('');
const dialogError = ref<string | null>(null);

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) {
      dialogError.value = null;
      selectedKindId.value =
        props.kinds.find((k) => eligibility(k).available)?.id ??
        props.kinds[0]?.id ??
        '';
    }
  },
  { immediate: true },
);

const selectedKind = computed(() =>
  props.kinds.find((k) => k.id === selectedKindId.value),
);

function eligibility(kind: AgentKindSummary): {
  available: boolean;
  reason: string | null;
} {
  if (!kind.enabled) {
    return { available: false, reason: 'Agent kind is disabled' };
  }
  if (kind.problems.length > 0) {
    return { available: false, reason: 'Agent kind is invalid' };
  }
  const missing = missingKindRequirements(
    props.workspace,
    kind.requires,
    props.connections,
  );
  if (missing.length > 0) {
    return { available: false, reason: missing.join('; ') };
  }
  return { available: true, reason: null };
}

function close(): void {
  emit('update:open', false);
}

function onSubmit(settings: Record<string, unknown>): void {
  const kind = selectedKind.value;
  if (!kind || !eligibility(kind).available) {
    return;
  }
  emit('create', { kindId: kind.id, settings });
}

function exposeError(message: string | null): void {
  dialogError.value = message;
}

defineExpose({ setError: exposeError });
</script>

<template>
  <dialog v-if="open" open class="dialog" data-testid="add-agent-dialog">
    <header>
      <h2>Add agent</h2>
      <button type="button" class="close" aria-label="Close" @click="close">×</button>
    </header>
    <p v-if="dialogError" class="error">{{ dialogError }}</p>
    <label class="field">
      <span>Agent kind</span>
      <select
        v-model="selectedKindId"
        data-testid="kind-select"
        :disabled="busy"
      >
        <option
          v-for="kind in kinds"
          :key="kind.id"
          :value="kind.id"
          :disabled="!eligibility(kind).available"
          :data-testid="`kind-option-${kind.id}`"
        >
          {{ kind.name }} ({{ kind.id }})
        </option>
      </select>
    </label>
  <p
    v-if="selectedKind && !eligibility(selectedKind).available"
    class="reason"
    data-testid="kind-unavailable-reason"
  >
    {{ eligibility(selectedKind).reason }}
  </p>
    <SchemaForm
      v-if="selectedKind?.settingsSchema"
      :schema="selectedKind.settingsSchema"
      :disabled="busy || !eligibility(selectedKind).available"
      data-testid="add-agent-schema"
      @submit="onSubmit"
    />
    <SchemaForm
      v-else-if="selectedKind"
      :schema="{ type: 'object', properties: {} }"
      :disabled="busy || !eligibility(selectedKind).available"
      @submit="onSubmit"
    />
  </dialog>
</template>

<style scoped>
.dialog {
  border: 1px solid #cbd5e1;
  border-radius: 0.5rem;
  padding: 1rem 1.25rem;
  max-width: 36rem;
  width: 100%;
}
header {
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.close {
  border: none;
  background: transparent;
  font-size: 1.5rem;
  line-height: 1;
  cursor: pointer;
}
.field {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
  margin: 1rem 0;
}
.error,
.reason {
  color: #b91c1c;
  font-size: 0.875rem;
}
.reason {
  color: #92400e;
}
</style>