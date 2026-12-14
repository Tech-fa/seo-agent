<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { MAIL_SEND_ACTION_TYPE, REPO_CHANGE_ACTION_TYPE } from './approval-types';

interface ApprovalRow {
  id: string;
  instanceId: string;
  workspaceId: string;
  actionType: string;
  summary: string;
  status: string;
  draft: Record<string, unknown>;
}

const approvals = ref<ApprovalRow[]>([]);
const loading = ref(true);
const error = ref<string | null>(null);
const rejectNotes = ref<Record<string, string>>({});
const mailEdits = ref<Record<string, { subject: string; body: string }>>({});

async function load(): Promise<void> {
  loading.value = true;
  error.value = null;
  const res = await fetch('/api/approvals');
  if (!res.ok) {
    error.value = 'Failed to load approvals';
    loading.value = false;
    return;
  }
  const data = (await res.json()) as { approvals: ApprovalRow[] };
  approvals.value = data.approvals;
  for (const row of data.approvals) {
    if (row.actionType === MAIL_SEND_ACTION_TYPE) {
      mailEdits.value[row.id] = {
        subject: String(row.draft.subject ?? ''),
        body: String(row.draft.body ?? ''),
      };
    }
    rejectNotes.value[row.id] = '';
  }
  loading.value = false;
}

onMounted(() => {
  void load();
});

const sorted = computed(() =>
  [...approvals.value].sort((a, b) => a.id.localeCompare(b.id)),
);

async function approve(id: string): Promise<void> {
  const row = approvals.value.find((r) => r.id === id);
  const body: { draftPatch?: { subject: string; body: string } } = {};
  if (row?.actionType === MAIL_SEND_ACTION_TYPE) {
    body.draftPatch = mailEdits.value[id];
  }
  await fetch(`/api/approvals/${id}/approve`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  await load();
}

async function reject(id: string): Promise<void> {
  const note = rejectNotes.value[id] ?? '';
  await fetch(`/api/approvals/${id}/reject`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ note }),
  });
  await load();
}

function diffText(row: ApprovalRow): string {
  const draft = row.draft;
  if (typeof draft.unifiedDiff === 'string') {
    return draft.unifiedDiff;
  }
  return '';
}
</script>

<template>
  <section class="approvals">
    <h1>Approvals</h1>
    <p v-if="loading" class="muted">Loading queue…</p>
    <p v-else-if="error" class="error">{{ error }}</p>
    <p v-else-if="sorted.length === 0" class="muted">No pending approvals.</p>

    <article
      v-for="row in sorted"
      :key="row.id"
      class="card"
      :data-testid="`approval-${row.id}`"
    >
      <header>
        <strong>{{ row.summary }}</strong>
        <span class="meta">{{ row.actionType }} · {{ row.instanceId }}</span>
      </header>

      <div v-if="row.actionType === MAIL_SEND_ACTION_TYPE" class="body">
        <label>
          Subject
          <input
            v-model="mailEdits[row.id].subject"
            :data-testid="`mail-subject-${row.id}`"
          />
        </label>
        <label>
          Body
          <textarea
            v-model="mailEdits[row.id].body"
            rows="6"
            :data-testid="`mail-body-${row.id}`"
          />
        </label>
      </div>

      <pre
        v-else-if="row.actionType === REPO_CHANGE_ACTION_TYPE"
        class="diff"
        :data-testid="`diff-${row.id}`"
      >{{ diffText(row) }}</pre>

      <pre v-else class="diff">{{ JSON.stringify(row.draft, null, 2) }}</pre>

      <label class="reject-note">
        Reject note
        <input
          v-model="rejectNotes[row.id]"
          :data-testid="`reject-note-${row.id}`"
        />
      </label>

      <div class="actions">
        <button
          type="button"
          :data-testid="`approve-${row.id}`"
          @click="approve(row.id)"
        >
          Approve
        </button>
        <button
          type="button"
          class="danger"
          :data-testid="`reject-${row.id}`"
          @click="reject(row.id)"
        >
          Reject
        </button>
      </div>
    </article>
  </section>
</template>

<style scoped>
.muted {
  color: #64748b;
}
.error {
  color: #b91c1c;
}
.card {
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  padding: 1rem;
  margin-bottom: 1rem;
}
.meta {
  display: block;
  color: #64748b;
  font-size: 0.875rem;
}
.diff {
  background: #0f172a;
  color: #e2e8f0;
  padding: 0.75rem;
  overflow: auto;
  font-size: 0.8rem;
}
label {
  display: block;
  margin: 0.5rem 0;
}
input,
textarea {
  width: 100%;
  margin-top: 0.25rem;
}
.actions {
  display: flex;
  gap: 0.5rem;
  margin-top: 0.75rem;
}
.danger {
  background: #b91c1c;
  color: #fff;
}
</style>