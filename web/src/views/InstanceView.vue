<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import ConversationPanel from '../components/ConversationPanel.vue';
import ViewsPanel from '../components/ViewsPanel.vue';
import SchemaForm from '../components/SchemaForm.vue';
import { useAgents } from './agents/useAgents';
import { useInstances } from './workspaces/useInstances';

const props = defineProps<{ id: string }>();

const { fetchOne, patchSettings, resume } = useInstances();
const resumeBusy = ref(false);
const resumeError = ref<string | null>(null);
const { kinds, refresh: refreshKinds } = useAgents();

const instance = ref<Awaited<ReturnType<typeof fetchOne>> | null>(null);
const loadError = ref<string | null>(null);
const settingsError = ref<string | null>(null);
const settingsBusy = ref(false);

const kind = computed(() =>
  kinds.value.find((k) => k.id === instance.value?.kindId),
);

const settingsSchema = computed(
  () => kind.value?.settingsSchema ?? { type: 'object', properties: {} },
);

async function load(): Promise<void> {
  loadError.value = null;
  try {
    instance.value = await fetchOne(props.id);
  } catch (e) {
    loadError.value = e instanceof Error ? e.message : 'Instance not found';
    instance.value = null;
  }
}

onMounted(async () => {
  await refreshKinds();
  await load();
});

watch(
  () => props.id,
  () => {
    void load();
  },
);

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
</script>

<template>
  <section>
    <p class="back">
      <RouterLink
        v-if="instance"
        :to="`/workspaces/${instance.workspaceId}`"
      >
        ← Workspace
      </RouterLink>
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
      <section class="settings">
        <h2>Settings</h2>
        <p v-if="settingsError" class="error">{{ settingsError }}</p>
        <SchemaForm
          :schema="settingsSchema"
          :model-value="instance.settings"
          :disabled="settingsBusy"
          data-testid="instance-settings-form"
          @submit="onSettingsSubmit"
        />
      </section>
      <ConversationPanel :instance-id="id" />
      <ViewsPanel :instance-id="id" />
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
.settings {
  margin: 1rem 0 1.5rem;
  padding-bottom: 1rem;
  border-bottom: 1px solid #e2e8f0;
}
</style>