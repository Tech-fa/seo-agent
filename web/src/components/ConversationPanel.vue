<script setup lang="ts">
import DOMPurify from 'dompurify';
import { marked } from 'marked';
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';

export interface TranscriptEntry {
  id: string;
  runId: string;
  recordedAt: string;
  update: Record<string, unknown>;
}

export interface QueuedMessage {
  id: string;
  text: string;
  createdAt: string;
}

const props = defineProps<{
  instanceId: string;
  /** @internal Vitest injects transcript rows without HTTP. */
  debugEntries?: TranscriptEntry[];
}>();

const entries = ref<TranscriptEntry[]>([]);
const queue = ref<QueuedMessage[]>([]);
const draft = ref('');
const cancelPass = ref(false);
const sending = ref(false);
const loadError = ref<string | null>(null);
const streamError = ref<string | null>(null);

const expandedToolCalls = ref<Set<string>>(new Set());

function updateKind(update: Record<string, unknown>): string {
  return String(update.sessionUpdate ?? 'unknown');
}

function textFromUpdate(update: Record<string, unknown>): string {
  const content = update.content as { type?: string; text?: string } | undefined;
  if (content?.text) {
    return content.text;
  }
  const toolCall = update.toolCall as { title?: string } | undefined;
  if (toolCall?.title) {
    return toolCall.title;
  }
  return JSON.stringify(update);
}

function renderMarkdown(source: string): string {
  const html = marked.parse(source, { async: false }) as string;
  return DOMPurify.sanitize(html);
}

const displayEntries = computed(() =>
  entries.value.map((entry) => {
    const kind = updateKind(entry.update);
    const rawText = textFromUpdate(entry.update);
    return {
      ...entry,
      kind,
      html:
        kind === 'agent_message_chunk' || kind === 'user_message'
          ? renderMarkdown(rawText)
          : null,
      plain: kind !== 'agent_message_chunk' && kind !== 'user_message' ? rawText : null,
    };
  }),
);

function toggleToolCall(id: string): void {
  const next = new Set(expandedToolCalls.value);
  if (next.has(id)) {
    next.delete(id);
  } else {
    next.add(id);
  }
  expandedToolCalls.value = next;
}

async function loadTranscript(): Promise<void> {
  loadError.value = null;
  const res = await fetch(`/api/instances/${props.instanceId}/transcript`);
  if (!res.ok) {
    loadError.value = 'Could not load conversation';
    return;
  }
  const body = (await res.json()) as {
    entries: TranscriptEntry[];
    queue: QueuedMessage[];
  };
  entries.value = body.entries ?? [];
  queue.value = body.queue ?? [];
}

function applyStreamPayload(data: Record<string, unknown>): void {
  if (data.type === 'session_update') {
    const update = data.update as Record<string, unknown>;
    entries.value.push({
      id: crypto.randomUUID(),
      runId: String(data.runId ?? ''),
      recordedAt: new Date().toISOString(),
      update,
    });
    return;
  }
  if (data.type === 'user_message') {
    entries.value.push({
      id: crypto.randomUUID(),
      runId: String(data.runId ?? ''),
      recordedAt: new Date().toISOString(),
      update: {
        sessionUpdate: 'user_message',
        content: { type: 'text', text: String(data.text ?? '') },
      },
    });
    return;
  }
  if (data.type === 'queue_changed') {
    queue.value = (data.queue as QueuedMessage[]) ?? [];
  }
}

let eventSource: EventSource | null = null;

function connectStream(): void {
  streamError.value = null;
  eventSource?.close();
  eventSource = new EventSource(`/api/instances/${props.instanceId}/stream`);
  eventSource.onmessage = (event) => {
    try {
      const data = JSON.parse(event.data) as Record<string, unknown>;
      applyStreamPayload(data);
    } catch {
      streamError.value = 'Malformed stream event';
    }
  };
  eventSource.onerror = () => {
    streamError.value = 'Live stream disconnected';
    eventSource?.close();
    eventSource = null;
  };
}

async function sendMessage(): Promise<void> {
  const text = draft.value.trim();
  if (!text || sending.value) {
    return;
  }
  sending.value = true;
  try {
    const res = await fetch(`/api/instances/${props.instanceId}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, cancelPass: cancelPass.value }),
    });
    if (!res.ok) {
      loadError.value = 'Could not send message';
      return;
    }
    const body = (await res.json()) as {
      status: string;
      queue?: QueuedMessage[];
    };
    if (body.status === 'queued' && body.queue) {
      queue.value = body.queue;
    }
    draft.value = '';
    cancelPass.value = false;
  } finally {
    sending.value = false;
  }
}

watch(
  () => props.debugEntries,
  (rows) => {
    if (rows) {
      entries.value = rows;
    }
  },
  { immediate: true },
);

onMounted(() => {
  if (props.debugEntries) {
    return;
  }
  void loadTranscript();
  connectStream();
});

onUnmounted(() => {
  eventSource?.close();
});
</script>

<template>
  <section class="conversation">
    <p v-if="loadError" class="error">{{ loadError }}</p>
    <p v-if="streamError" class="warn">{{ streamError }}</p>

    <div v-if="queue.length" class="queue" data-testid="message-queue">
      <h3>Queued ({{ queue.length }})</h3>
      <ul>
        <li v-for="item in queue" :key="item.id">{{ item.text }}</li>
      </ul>
    </div>

    <ol class="transcript" data-testid="transcript">
      <li
        v-for="entry in displayEntries"
        :key="entry.id"
        class="entry"
        :data-kind="entry.kind"
      >
        <span class="kind">{{ entry.kind }}</span>
        <div
          v-if="entry.html"
          class="body markdown"
          v-html="entry.html"
        />
        <details
          v-else-if="entry.kind === 'tool_call'"
          :open="expandedToolCalls.has(entry.id)"
          class="tool-call"
          @toggle="
            toggleToolCall(entry.id);
            ($event.target as HTMLDetailsElement).open =
              expandedToolCalls.has(entry.id)
          "
        >
          <summary>{{ entry.plain }}</summary>
          <pre>{{ JSON.stringify(entry.update, null, 2) }}</pre>
        </details>
        <p v-else class="body">{{ entry.plain }}</p>
      </li>
    </ol>

    <form class="composer" @submit.prevent="sendMessage">
      <textarea
        v-model="draft"
        rows="3"
        placeholder="Message this agent…"
        aria-label="Message"
      />
      <label class="cancel">
        <input v-model="cancelPass" type="checkbox" />
        Cancel current pass
      </label>
      <button type="submit" :disabled="sending || !draft.trim()">
        Send
      </button>
    </form>
  </section>
</template>

<style scoped>
.conversation {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.error {
  color: #b91c1c;
}

.warn {
  color: #b45309;
}

.queue {
  border: 1px dashed #cbd5e1;
  border-radius: 8px;
  padding: 0.75rem 1rem;
  background: #f8fafc;
}

.queue h3 {
  margin: 0 0 0.5rem;
  font-size: 0.9rem;
}

.transcript {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}

.entry {
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  padding: 0.75rem 1rem;
}

.kind {
  display: inline-block;
  font-size: 0.75rem;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: #64748b;
  margin-bottom: 0.35rem;
}

.body {
  margin: 0;
}

.markdown :deep(script) {
  display: none !important;
}

.composer {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.composer textarea {
  width: 100%;
  font: inherit;
  padding: 0.5rem;
  border-radius: 6px;
  border: 1px solid #cbd5e1;
}

.cancel {
  font-size: 0.9rem;
  display: flex;
  align-items: center;
  gap: 0.35rem;
}

button {
  align-self: flex-start;
  padding: 0.45rem 1rem;
  border-radius: 6px;
  border: none;
  background: #1d4ed8;
  color: #fff;
  cursor: pointer;
}

button:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
</style>