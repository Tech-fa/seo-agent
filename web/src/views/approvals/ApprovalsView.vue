<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import {
  MAIL_SEND_ACTION_TYPE,
  NEW_PAGE_QUESTION_ACTION_TYPE,
  REPO_CHANGE_ACTION_TYPE,
} from './approval-types';

interface ApprovalRow {
  id: string;
  instanceId: string;
  workspaceId: string;
  actionType: string;
  summary: string;
  status: string;
  executionDetail?: string;
  draft: Record<string, unknown>;
}

interface ReviewedClaim {
  text: string;
  status: 'sourced' | 'no_source' | 'source_mismatch' | 'not_listed' | 'not_checked';
  sourceKind?: string;
  sourceFrom?: string;
  sourceText?: string;
}

const SOURCE_LABELS: Record<string, string> = {
  owner_answer: 'Your answer',
  project: 'Project',
  photo: 'Photo',
  testimonial: 'Testimonial',
  price: 'Price',
  faq: 'FAQ',
  fact: 'Fact',
  site: 'Same words',
};

const UNPROVEN_LABELS: Record<string, string> = {
  no_source: 'No source. Check that this is true.',
  source_mismatch: 'The source does not say all of this.',
  not_listed: 'No source. The agent did not mention this one.',
  not_checked: 'Some text in this file could not be checked. Read it in the change below.',
};

const approvals = ref<ApprovalRow[]>([]);
const loading = ref(true);
const error = ref<string | null>(null);
const rejectNotes = ref<Record<string, string>>({});
const answers = ref<Record<string, string[]>>({});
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
    // Handling one approval reloads the list; keep what was typed in the others.
    answers.value[row.id] ??= questionsOf(row).map(() => '');
    rejectNotes.value[row.id] ??= '';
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
  const body: {
    draftPatch?: { subject: string; body: string } | { answers: string[] };
  } = {};
  if (row?.actionType === MAIL_SEND_ACTION_TYPE) {
    body.draftPatch = mailEdits.value[id];
  } else if (row && questionsOf(row).length > 0) {
    body.draftPatch = { answers: answers.value[id] ?? [] };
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

async function decideMaybeSent(id: string, sendAgain: boolean): Promise<void> {
  await fetch(`/api/approvals/${id}/maybe-sent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sendAgain }),
  });
  await load();
}

function questionsOf(row: ApprovalRow): string[] {
  return row.actionType === NEW_PAGE_QUESTION_ACTION_TYPE &&
    Array.isArray(row.draft.questions)
    ? row.draft.questions.map(String)
    : [];
}

function hasAnswer(row: ApprovalRow): boolean {
  return (answers.value[row.id] ?? []).some((text) => text.trim() !== '');
}

/** Null when the claims of this change were not checked. Unproven claims come first. */
function claimsOf(row: ApprovalRow): ReviewedClaim[] | null {
  if (!Array.isArray(row.draft.claims)) {
    return null;
  }
  const claims = row.draft.claims as ReviewedClaim[];
  return [
    ...claims.filter((claim) => claim.status !== 'sourced'),
    ...claims.filter((claim) => claim.status === 'sourced'),
  ];
}

function unprovenCount(claims: ReviewedClaim[]): number {
  return claims.filter((claim) => claim.status !== 'sourced').length;
}

function sourceLine(claim: ReviewedClaim): string {
  const label = SOURCE_LABELS[claim.sourceKind ?? ''] ?? 'Source';
  return claim.sourceKind === 'owner_answer'
    ? `${label} to “${claim.sourceFrom}”`
    : `${label} on ${claim.sourceFrom}`;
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

      <template v-if="row.status === 'maybe_sent'">
        <p class="error" :data-testid="`maybe-sent-${row.id}`">
          This email may have been sent. Look in the Sent folder of your Gmail
          before you send it again.
        </p>
        <p v-if="row.executionDetail" class="meta">{{ row.executionDetail }}</p>
        <p>To: {{ row.draft.to }}</p>
        <p>Subject: {{ row.draft.subject }}</p>
        <pre class="diff">{{ row.draft.body }}</pre>
        <div class="actions">
          <button
            type="button"
            :data-testid="`send-again-${row.id}`"
            @click="decideMaybeSent(row.id, true)"
          >
            Send again
          </button>
          <button
            type="button"
            :data-testid="`not-again-${row.id}`"
            @click="decideMaybeSent(row.id, false)"
          >
            Do not send again
          </button>
        </div>
      </template>

      <div v-else-if="row.actionType === MAIL_SEND_ACTION_TYPE" class="body">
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

      <template v-else-if="row.actionType === REPO_CHANGE_ACTION_TYPE">
        <section
          v-if="claimsOf(row)"
          class="claims"
          :data-testid="`claims-${row.id}`"
        >
          <h2>Facts on this page</h2>
          <p v-if="claimsOf(row)!.length === 0" class="muted">
            This check found no facts. It can miss some, so read the page too.
          </p>
          <p v-else-if="unprovenCount(claimsOf(row)!) > 0" class="error">
            {{ unprovenCount(claimsOf(row)!) }} of {{ claimsOf(row)!.length }}
            have no confirmed source. Check them before you approve.
          </p>
          <p v-else class="muted">
            Every fact this check found has a source. It can miss some, so read
            the page too.
          </p>
          <ul>
            <li
              v-for="(claim, index) in claimsOf(row)!"
              :key="index"
              :class="{ unproven: claim.status !== 'sourced' }"
            >
              <span class="claim">{{ claim.text }}</span>
              <span v-if="claim.status !== 'sourced'" class="warning">
                {{ UNPROVEN_LABELS[claim.status] }}
              </span>
              <span v-if="claim.sourceFrom" class="meta">
                {{ sourceLine(claim) }}: “{{ claim.sourceText }}”
              </span>
            </li>
          </ul>
        </section>
        <pre class="diff" :data-testid="`diff-${row.id}`">{{ diffText(row) }}</pre>
      </template>

      <div
        v-else-if="questionsOf(row).length > 0"
        class="body"
        :data-testid="`questions-${row.id}`"
      >
        <p>
          The site does not show enough real proof for this page yet. Your
          answers may be published, so write only what is true. Leave a box empty
          if you have nothing for it, or reject to skip this topic.
        </p>
        <p v-if="row.draft.improvePage" class="muted">
          If you have nothing to add, improving {{ row.draft.improvePage }} is the
          better choice.
        </p>
        <label v-for="(question, index) in questionsOf(row)" :key="index">
          {{ question }}
          <textarea
            v-model="answers[row.id][index]"
            rows="3"
            :data-testid="`answer-${row.id}-${index}`"
          />
        </label>
      </div>

      <pre v-else class="diff">{{ JSON.stringify(row.draft, null, 2) }}</pre>

      <label v-if="row.status !== 'maybe_sent'" class="reject-note">
        Reject note
        <input
          v-model="rejectNotes[row.id]"
          :data-testid="`reject-note-${row.id}`"
        />
      </label>

      <div v-if="row.status !== 'maybe_sent'" class="actions">
        <button
          type="button"
          :disabled="questionsOf(row).length > 0 && !hasAnswer(row)"
          :data-testid="`approve-${row.id}`"
          @click="approve(row.id)"
        >
          {{ questionsOf(row).length > 0 ? 'Send answers' : 'Approve' }}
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
.claims h2 {
  font-size: 1rem;
  margin: 0.75rem 0 0.25rem;
}
.claims ul {
  list-style: none;
  margin: 0;
  padding: 0;
}
.claims li {
  border-left: 3px solid #cbd5e1;
  margin: 0.5rem 0;
  padding-left: 0.75rem;
}
.claims li.unproven {
  border-left-color: #b91c1c;
}
.claim,
.warning {
  display: block;
  overflow-wrap: anywhere;
}
.warning {
  color: #b91c1c;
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