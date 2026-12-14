<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import ConversationPanel from '../../components/ConversationPanel.vue';
import ViewsPanel from '../../components/ViewsPanel.vue';
import SchemaForm from '../../components/SchemaForm.vue';
import type { ViewDocument } from '../../components/widgets/viewTypes';
import { useAgents } from '../agents/useAgents';
import { useInstances } from '../workspaces/useInstances';
import type { InstanceSummary } from '../workspaces/instance.types';

type TabId =
  | 'conversation'
  | 'runs'
  | 'changes'
  | 'profile'
  | 'settings'
  | 'views';

interface RunListItem {
  id: string;
  outcome?: string;
  taskId?: string;
  reason?: string;
  durationMs?: number | null;
  endedAt?: string;
}

interface RunDetail extends RunListItem {
  toolCalls: Array<{ name: string; resultSummary: string }>;
  commits: string[];
  prompt: string;
}

interface ChangeListItem {
  id: string;
  state: string;
  verdict?: { outcome?: string };
  evidence?: Record<string, unknown>;
  message?: string;
}

const props = defineProps<{
  id: string;
  /** @internal Vitest supplies views without HTTP. */
  debugViews?: ViewDocument[];
  debugRuns?: RunListItem[];
  debugRunDetail?: RunDetail;
  debugChanges?: ChangeListItem[];
}>();

const { fetchOne, patchSettings, patchProfile, resume } = useInstances();
const { kinds, refresh: refreshKinds } = useAgents();

const instance = ref<InstanceSummary | null>(null);
const loadError = ref<string | null>(null);
const activeTab = ref<TabId>('conversation');
const resumeBusy = ref(false);
const resumeError = ref<string | null>(null);

const runs = ref<RunListItem[]>([]);
const selectedRunId = ref<string | null>(null);
const runDetail = ref<RunDetail | null>(null);
const changes = ref<ChangeListItem[]>([]);
const tabError = ref<string | null>(null);

const settingsError = ref<string | null>(null);
const settingsBusy = ref(false);
const profileDraft = ref<Record<string, string>>({});
const profileError = ref<string | null>(null);
const profileBusy = ref(false);

const kind = computed(() =>
  kinds.value.find((k) => k.id === instance.value?.kindId),
);

const settingsSchema = computed(
  () => kind.value?.settingsSchema ?? { type: 'object', properties: {} },
);

const profileKeys = computed(() => Object.keys(profileDraft.value));

async function load(): Promise<void> {
  loadError.value = null;
  try {
    instance.value = await fetchOne(props.id);
    profileDraft.value = Object.fromEntries(
      Object.entries(instance.value.profile ?? {}).map(([key, field]) => [
        key,
        String(field.value ?? ''),
      ]),
    );
  } catch (e) {
    loadError.value = e instanceof Error ? e.message : 'Instance not found';
    instance.value = null;
  }
}

async function loadRuns(): Promise<void> {
  tabError.value = null;
  if (props.debugRuns) {
    runs.value = props.debugRuns;
    if (props.debugRunDetail) {
      selectedRunId.value = props.debugRunDetail.id;
      runDetail.value = props.debugRunDetail;
    }
    return;
  }
  const res = await fetch(`/api/instances/${props.id}/runs`);
  if (!res.ok) {
    tabError.value = 'Could not load runs';
    return;
  }
  const body = (await res.json()) as { runs: RunListItem[] };
  runs.value = body.runs ?? [];
  if (!selectedRunId.value && runs.value[0]) {
    await loadRunDetail(runs.value[0].id);
  }
}

async function loadRunDetail(runId: string): Promise<void> {
  selectedRunId.value = runId;
  if (props.debugRunDetail && props.debugRunDetail.id === runId) {
    runDetail.value = props.debugRunDetail;
    return;
  }
  const res = await fetch(
    `/api/instances/${props.id}/runs/${encodeURIComponent(runId)}`,
  );
  if (!res.ok) {
    tabError.value = 'Could not load run detail';
    return;
  }
  const body = (await res.json()) as { run: RunDetail };
  runDetail.value = body.run;
}

async function loadChanges(): Promise<void> {
  tabError.value = null;
  if (props.debugChanges) {
    changes.value = props.debugChanges;
    return;
  }
  const res = await fetch(`/api/instances/${props.id}/changes`);
  if (!res.ok) {
    tabError.value = 'Could not load changes';
    return;
  }
  const body = (await res.json()) as { changes: ChangeListItem[] };
  changes.value = body.changes ?? [];
}

let eventSource: EventSource | null = null;

function connectStream(): void {
  if (props.debugRuns) {
    return;
  }
  eventSource?.close();
  eventSource = new EventSource(`/api/instances/${props.id}/stream`);
  eventSource.addEventListener('instance_state', (event) => {
    try {
      const data = JSON.parse(event.data) as {
        state?: InstanceSummary['state'];
      };
      if (data.state && instance.value) {
        instance.value = { ...instance.value, state: data.state };
      }
    } catch {
      /* ignore */
    }
  });
}

onMounted(async () => {
  await refreshKinds();
  await load();
  connectStream();
});

onUnmounted(() => {
  eventSource?.close();
});

watch(
  () => props.id,
  () => {
    void load();
    connectStream();
  },
);

watch(activeTab, (tab) => {
  if (tab === 'runs') {
    void loadRuns();
  } else if (tab === 'changes') {
    void loadChanges();
  }
});

async function onResume(): Promise<void> {
  if (!instance.value) {
    return;
  }
  resumeBusy.value = true;
  resumeError.value = null;
  try {
    instance.value = await resume(instance.value.id);
  } catch (e) {
    resumeError.value = e instanceof Error ? e.message : 'Resume failed';
  } finally {
    resumeBusy.value = false;
  }
}

async function onSettingsSubmit(settings: Record<string, unknown>): Promise<void> {
  if (!instance.value) {
    return;
  }
  settingsBusy.value = true;
  settingsError.value = null;
  try {
    instance.value = await patchSettings(instance.value.id, settings);
  } catch (e) {
    settingsError.value = e instanceof Error ? e.message : 'Save failed';
  } finally {
    settingsBusy.value = false;
  }
}

async function onProfileSave(): Promise<void> {
  if (!instance.value) {
    return;
  }
  profileBusy.value = true;
  profileError.value = null;
  try {
    instance.value = await patchProfile(instance.value.id, profileDraft.value);
  } catch (e) {
    profileError.value = e instanceof Error ? e.message : 'Save failed';
  } finally {
    profileBusy.value = false;
  }
}

const tabs: { id: TabId; label: string }[] = [
  { id: 'conversation', label: 'Conversation' },
  { id: 'runs', label: 'Runs' },
  { id: 'changes', label: 'Changes' },
  { id: 'profile', label: 'Profile' },
  { id: 'settings', label: 'Settings' },
  { id: 'views', label: 'Views' },
];
</script>

<template>
  <section data-testid="instance-view">
    <p class="back">
      <RouterLink to="/">← Home</RouterLink>
    </p>
    <template v-if="instance">
      <h1>{{ instance.kindId }}</h1>
      <p class="meta">Status: {{ instance.state.status }}</p>
      <div
        v-if="instance.state.status === 'waiting'"
        class="wait-banner"
      >
        <p>
          Waiting: {{ instance.state.reason }}
          <span v-if="instance.state.detail"> — {{ instance.state.detail }}</span>
        </p>
        <p v-if="resumeError" class="error">{{ resumeError }}</p>
        <button type="button" :disabled="resumeBusy" @click="onResume">
          Resume
        </button>
      </div>

      <nav class="tabs" role="tablist">
        <button
          v-for="tab in tabs"
          :key="tab.id"
          type="button"
          role="tab"
          :aria-selected="activeTab === tab.id"
          :data-testid="`tab-${tab.id}`"
          @click="activeTab = tab.id"
        >
          {{ tab.label }}
        </button>
      </nav>

      <p v-if="tabError" class="error">{{ tabError }}</p>

      <div v-if="activeTab === 'conversation'" class="panel">
        <ConversationPanel :instance-id="id" />
      </div>

      <div v-else-if="activeTab === 'runs'" class="panel" data-testid="runs-panel">
        <ul class="list">
          <li v-for="run in runs" :key="run.id">
            <button
              type="button"
              :data-selected="selectedRunId === run.id"
              @click="loadRunDetail(run.id)"
            >
              {{ run.outcome ?? '—' }} · {{ run.taskId ?? 'task' }}
              <span v-if="run.reason"> — {{ run.reason }}</span>
              <span v-if="run.durationMs != null"> ({{ run.durationMs }} ms)</span>
            </button>
          </li>
        </ul>
        <section v-if="runDetail" class="run-detail" data-testid="run-detail">
          <h3>Run detail</h3>
          <pre class="prompt" data-testid="run-prompt">{{ runDetail.prompt }}</pre>
          <h4>Tool calls</h4>
          <ul>
            <li
              v-for="(call, index) in runDetail.toolCalls"
              :key="index"
              data-testid="run-tool-call"
            >
              {{ call.name }}: {{ call.resultSummary }}
            </li>
          </ul>
          <h4>Commits</h4>
          <ul>
            <li v-for="sha in runDetail.commits" :key="sha" data-testid="run-commit">
              {{ sha }}
            </li>
          </ul>
        </section>
      </div>

      <div v-else-if="activeTab === 'changes'" class="panel" data-testid="changes-panel">
        <ul class="list">
          <li v-for="change in changes" :key="change.id" data-testid="change-row">
            <strong>{{ change.state }}</strong>
            <span v-if="change.verdict?.outcome">
              · verdict {{ change.verdict.outcome }}
            </span>
            <pre v-if="change.evidence" class="evidence">{{
              JSON.stringify(change.evidence, null, 2)
            }}</pre>
          </li>
        </ul>
      </div>

      <div v-else-if="activeTab === 'profile'" class="panel" data-testid="profile-panel">
        <p v-if="profileError" class="error">{{ profileError }}</p>
        <label v-for="key in profileKeys" :key="key" class="field">
          <span>{{ key }}</span>
          <input v-model="profileDraft[key]" type="text" />
        </label>
        <button type="button" :disabled="profileBusy" @click="onProfileSave">
          Save profile
        </button>
      </div>

      <div v-else-if="activeTab === 'settings'" class="panel">
        <p v-if="settingsError" class="error">{{ settingsError }}</p>
        <SchemaForm
          :schema="settingsSchema"
          :model-value="instance.settings"
          :disabled="settingsBusy"
          data-testid="instance-settings-form"
          @submit="onSettingsSubmit"
        />
      </div>

      <div v-else-if="activeTab === 'views'" class="panel" data-testid="views-panel">
        <ViewsPanel :instance-id="id" :debug-views="debugViews" />
      </div>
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
.meta {
  color: #64748b;
}
.error {
  color: #b91c1c;
}
.muted {
  color: #64748b;
}
.wait-banner {
  margin: 0.75rem 0 1rem;
  padding: 0.75rem 1rem;
  background: #fff7ed;
  border: 1px solid #fdba74;
  border-radius: 6px;
}
.tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem;
  margin: 1rem 0;
}
.tabs button {
  font: inherit;
  border: 1px solid #e2e8f0;
  background: #fff;
  padding: 0.35rem 0.65rem;
  border-radius: 6px;
  cursor: pointer;
}
.tabs button[aria-selected='true'] {
  background: #e0f2fe;
  border-color: #7dd3fc;
}
.panel {
  margin-top: 0.5rem;
}
.list {
  list-style: none;
  padding: 0;
  margin: 0 0 1rem;
}
.list button {
  font: inherit;
  border: none;
  background: transparent;
  text-align: left;
  padding: 0.35rem 0;
  cursor: pointer;
  color: #0369a1;
}
.list button[data-selected='true'] {
  font-weight: 600;
}
.prompt {
  white-space: pre-wrap;
  background: #f8fafc;
  padding: 0.75rem;
  border-radius: 6px;
  font-size: 0.85rem;
}
.evidence {
  font-size: 0.8rem;
  background: #f8fafc;
  padding: 0.5rem;
  border-radius: 4px;
}
.field {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  margin-bottom: 0.75rem;
}
</style>