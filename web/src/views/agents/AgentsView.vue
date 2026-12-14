<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useAgents } from './useAgents';

const { kinds, loading, error, refresh, setEnabled } = useAgents();
const actionError = ref<string | null>(null);
const togglingId = ref<string | null>(null);

onMounted(() => {
  void refresh();
});

function requirementsLabel(requires: {
  git?: boolean;
  connections?: { provider: string; scopes: string[] }[];
}): string {
  const parts: string[] = [];
  if (requires.git) {
    parts.push('git + origin');
  }
  for (const conn of requires.connections ?? []) {
    const scopes = conn.scopes.length ? conn.scopes.join(', ') : 'any scope';
    parts.push(`${conn.provider} (${scopes})`);
  }
  return parts.length ? parts.join('; ') : 'none';
}

async function onToggle(kindId: string, enabled: boolean): Promise<void> {
  actionError.value = null;
  togglingId.value = kindId;
  try {
    await setEnabled(kindId, enabled);
  } catch (e) {
    actionError.value = e instanceof Error ? e.message : 'Update failed';
  } finally {
    togglingId.value = null;
  }
}
</script>

<template>
  <section>
    <h1>Agent kinds</h1>
    <p class="muted">Code packs and data-defined agents registered on this platform.</p>
    <p v-if="error || actionError" class="error">{{ error ?? actionError }}</p>
    <p v-if="loading" class="muted">Loading…</p>
    <table v-else class="table" data-testid="agent-kinds-table">
      <thead>
        <tr>
          <th>Kind</th>
          <th>Version</th>
          <th>Requirements</th>
          <th>Enabled</th>
          <th>Problems</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="kind in kinds" :key="kind.id" :data-testid="`kind-row-${kind.id}`">
          <td>
            <strong>{{ kind.name }}</strong>
            <span class="kind-id">{{ kind.id }}</span>
            <p class="desc">{{ kind.description }}</p>
          </td>
          <td>{{ kind.version }}</td>
          <td>{{ requirementsLabel(kind.requires) }}</td>
          <td>
            <label class="toggle">
              <input
                type="checkbox"
                :checked="kind.enabled"
                :disabled="kind.problems.length > 0 || togglingId === kind.id"
                :data-testid="`enabled-${kind.id}`"
                @change="onToggle(kind.id, ($event.target as HTMLInputElement).checked)"
              />
              <span>{{ kind.enabled ? 'On' : 'Off' }}</span>
            </label>
          </td>
          <td>
            <ul v-if="kind.problems.length" class="problems" data-testid="kind-problems">
              <li v-for="(problem, index) in kind.problems" :key="index">
                {{ problem }}
              </li>
            </ul>
            <span v-else class="muted">—</span>
          </td>
        </tr>
      </tbody>
    </table>
  </section>
</template>

<style scoped>
.muted {
  color: #64748b;
}
.error {
  color: #b91c1c;
}
.table {
  width: 100%;
  border-collapse: collapse;
  margin-top: 1rem;
}
th,
td {
  border-bottom: 1px solid #e2e8f0;
  text-align: left;
  padding: 0.75rem 0.5rem;
  vertical-align: top;
}
.kind-id {
  display: block;
  color: #64748b;
  font-size: 0.875rem;
}
.desc {
  margin: 0.35rem 0 0;
  color: #475569;
  font-size: 0.875rem;
}
.problems {
  margin: 0;
  padding-left: 1.1rem;
  color: #b45309;
  font-size: 0.875rem;
}
.toggle {
  display: flex;
  align-items: center;
  gap: 0.35rem;
}
</style>