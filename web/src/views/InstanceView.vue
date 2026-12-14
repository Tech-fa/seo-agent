<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import ConversationPanel from '../components/ConversationPanel.vue';
import SchemaForm from '../components/SchemaForm.vue';
import { useAgents } from './agents/useAgents';
import { useInstances } from './workspaces/useInstances';

const props = defineProps<{ id: string }>();

const { fetchOne, patchSettings } = useInstances();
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
.settings {
  margin: 1rem 0 1.5rem;
  padding-bottom: 1rem;
  border-bottom: 1px solid #e2e8f0;
}
</style>