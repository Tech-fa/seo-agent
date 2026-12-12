<script setup lang="ts">
import { onMounted } from 'vue';
import { useConnections } from './useConnections';
import type { ConnectionSummary } from './connection.types';

const {
  connections,
  loading,
  error,
  actionLoading,
  load,
  connect,
  disconnect,
} = useConnections();

onMounted(() => {
  void load();
});

function statusLabel(status: ConnectionSummary['status']): string {
  switch (status) {
    case 'connected':
      return 'Connected';
    case 'reconnect_needed':
      return 'Reconnect needed';
    default:
      return 'Not connected';
  }
}

function primaryAction(conn: ConnectionSummary): {
  label: string;
  action: () => void;
} {
  if (conn.status === 'connected') {
    return {
      label: 'Disconnect',
      action: () => disconnect(conn.provider),
    };
  }
  if (conn.status === 'reconnect_needed') {
    return {
      label: 'Reconnect',
      action: () => connect(conn.provider),
    };
  }
  return {
    label: 'Connect',
    action: () => connect(conn.provider),
  };
}
</script>

<template>
  <section class="connections">
    <h2>Connections</h2>
    <p class="muted">
      Outside accounts (Google first). Scopes are the union of what your enabled packs need and platform mail.
    </p>

    <p v-if="loading" class="muted">Loading…</p>
    <p v-if="error" class="error">{{ error }}</p>

    <ul v-if="connections.length" class="list">
      <li v-for="conn in connections" :key="conn.provider" class="card">
        <header>
          <strong>{{ conn.provider }}</strong>
          <span class="badge" :data-status="conn.status">{{ statusLabel(conn.status) }}</span>
        </header>

        <div class="block">
          <h3>Required scopes</h3>
          <ul>
            <li v-for="scope in conn.requiredScopes" :key="scope">{{ scope }}</li>
          </ul>
        </div>

        <div v-if="conn.grantedScopes.length" class="block">
          <h3>Granted scopes</h3>
          <ul>
            <li v-for="scope in conn.grantedScopes" :key="`g-${scope}`">{{ scope }}</li>
          </ul>
        </div>

        <div class="block">
          <h3>Packs using this connection</h3>
          <p v-if="!conn.usingPacks.length" class="muted">None</p>
          <ul v-else>
            <li v-for="pack in conn.usingPacks" :key="pack">{{ pack }}</li>
          </ul>
        </div>

        <button
          type="button"
          class="primary"
          :disabled="actionLoading === conn.provider"
          @click="primaryAction(conn).action()"
        >
          {{ primaryAction(conn).label }}
        </button>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.connections {
  margin-top: 1.5rem;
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
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.card {
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  padding: 1rem;
}

header {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  margin-bottom: 0.75rem;
}

.badge {
  font-size: 0.85rem;
  padding: 0.15rem 0.5rem;
  border-radius: 999px;
  background: #f1f5f9;
}

.badge[data-status='connected'] {
  background: #dcfce7;
  color: #166534;
}

.badge[data-status='reconnect_needed'] {
  background: #fef3c7;
  color: #92400e;
}

.block {
  margin-bottom: 0.75rem;
}

.block h3 {
  font-size: 0.9rem;
  margin: 0 0 0.25rem;
}

.block ul {
  margin: 0;
  padding-left: 1.25rem;
}

.primary {
  margin-top: 0.5rem;
}
</style>