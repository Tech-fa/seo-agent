<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import AgentEditor, {
  type AgentEditorPayload,
} from './AgentEditor.vue';

interface AgentKindRow {
  id: string;
  name: string;
  description: string;
  version: string;
  enabled: boolean;
  problems: string[];
  source: 'code' | 'data';
}

const kinds = ref<AgentKindRow[]>([]);
const shareableTools = ref<
  { name: string; description: string; readOnly: boolean }[]
>([]);
const editorOpen = ref(false);
const editorMode = ref<'create' | 'edit'>('create');
const loading = ref(true);
const error = ref('');

async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  const [agentsRes, toolsRes] = await Promise.all([
    fetch('/api/agents'),
    fetch('/api/agents/shareable-tools'),
  ]);
  if (!agentsRes.ok) {
    error.value = 'Failed to load agents';
    loading.value = false;
    return;
  }
  const agentsBody = (await agentsRes.json()) as { kinds: AgentKindRow[] };
  kinds.value = agentsBody.kinds;
  if (toolsRes.ok) {
    const toolsBody = (await toolsRes.json()) as {
      tools: { name: string; description: string; readOnly: boolean }[];
    };
    shareableTools.value = toolsBody.tools;
  }
  loading.value = false;
}

onMounted(() => {
  void load();
});

const dataKinds = computed(() => kinds.value);

function openCreate(): void {
  editorMode.value = 'create';
  editorOpen.value = true;
}

async function toggleEnabled(kind: AgentKindRow): Promise<void> {
  await fetch(`/api/agents/${encodeURIComponent(kind.id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled: !kind.enabled }),
  });
  await load();
}

function toApiBody(payload: AgentEditorPayload): Record<string, unknown> {
  return {
    id: payload.id,
    name: payload.name,
    description: payload.description,
    rolePrompt: payload.rolePrompt,
    requires: { git: payload.requiresGit },
    tasks: payload.tasks,
  };
}

async function saveAgent(payload: AgentEditorPayload): Promise<void> {
  const body = toApiBody(payload);
  const res = await fetch('/api/agents', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    error.value = 'Failed to save agent';
    return;
  }
  editorOpen.value = false;
  await load();
}
</script>

<template>
  <section>
    <header class="header">
      <div>
        <h1>Agent kinds</h1>
        <p class="muted">Code packs and data-defined agents.</p>
      </div>
      <button type="button" data-testid="new-agent" @click="openCreate">
        New agent
      </button>
    </header>

    <p v-if="error" class="error">{{ error }}</p>
    <p v-if="loading" class="muted">Loading…</p>

    <ul v-else class="list" data-testid="agent-list">
      <li v-for="kind in dataKinds" :key="kind.id" class="row">
        <div>
          <strong>{{ kind.name }}</strong>
          <span class="badge">{{ kind.source }}</span>
          <p class="muted">{{ kind.description }}</p>
          <ul v-if="kind.problems.length" class="problems">
            <li v-for="(problem, idx) in kind.problems" :key="idx">
              {{ problem }}
            </li>
          </ul>
        </div>
        <button
          type="button"
          :data-testid="`toggle-${kind.id}`"
          @click="toggleEnabled(kind)"
        >
          {{ kind.enabled ? 'Disable' : 'Enable' }}
        </button>
      </li>
    </ul>

    <AgentEditor
      :open="editorOpen"
      :mode="editorMode"
      :shareable-tools="shareableTools"
      @close="editorOpen = false"
      @save="saveAgent"
    />
  </section>
</template>

<style scoped>
.header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 1rem;
}
.muted {
  color: #64748b;
}
.error {
  color: #b91c1c;
}
.list {
  list-style: none;
  padding: 0;
  margin: 1rem 0 0;
}
.row {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  padding: 0.75rem 0;
  border-bottom: 1px solid #e2e8f0;
}
.badge {
  margin-left: 0.5rem;
  font-size: 0.75rem;
  color: #475569;
}
.problems {
  color: #b45309;
  margin: 0.25rem 0 0;
  padding-left: 1.25rem;
}
</style>