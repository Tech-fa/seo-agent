<script setup lang="ts">
import { onMounted, ref } from 'vue';

interface MailSettings {
  alertEmail?: string;
  mailSenderName: string;
  mailOptOutLine: string;
  weeklySummaryEnabled: boolean;
  weeklySummaryDay: number;
  weeklySummaryTime: string;
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const settings = ref<MailSettings | null>(null);
const loading = ref(false);
const saving = ref(false);
const testing = ref(false);
const error = ref<string | null>(null);
const message = ref<string | null>(null);

async function load(): Promise<void> {
  loading.value = true;
  error.value = null;
  try {
    const res = await fetch('/api/mail/settings');
    if (!res.ok) {
      throw new Error(await res.text());
    }
    settings.value = (await res.json()) as MailSettings;
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Failed to load mail settings';
  } finally {
    loading.value = false;
  }
}

async function save(): Promise<void> {
  if (!settings.value) {
    return;
  }
  saving.value = true;
  error.value = null;
  message.value = null;
  try {
    const res = await fetch('/api/mail/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(settings.value),
    });
    if (!res.ok) {
      throw new Error(await res.text());
    }
    settings.value = (await res.json()) as MailSettings;
    message.value = 'Saved.';
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Save failed';
  } finally {
    saving.value = false;
  }
}

async function sendTest(): Promise<void> {
  testing.value = true;
  error.value = null;
  message.value = null;
  try {
    const res = await fetch('/api/mail/test-alert', { method: 'POST' });
    if (!res.ok) {
      throw new Error(await res.text());
    }
    const body = (await res.json()) as { messageId: string };
    message.value = `Test alert sent (${body.messageId}). Check your inbox.`;
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Test failed';
  } finally {
    testing.value = false;
  }
}

onMounted(() => {
  void load();
});
</script>

<template>
  <section class="mail-settings">
    <h2>Mail & alerts</h2>
    <p class="muted">
      Human-needed moments send one email. Outbound mail uses your name and the opt-out line below.
    </p>
    <p v-if="loading" class="muted">Loading…</p>
    <p v-if="error" class="error">{{ error }}</p>
    <p v-if="message" class="ok">{{ message }}</p>
    <form v-if="settings" class="form" @submit.prevent="save">
      <label>
        Alert email
        <input v-model="settings.alertEmail" type="email" placeholder="defaults to connected Gmail" />
      </label>
      <label>
        Your name on outbound mail
        <input v-model="settings.mailSenderName" type="text" required />
      </label>
      <label>
        Required opt-out line
        <textarea v-model="settings.mailOptOutLine" rows="2" required />
      </label>
      <fieldset>
        <legend>Weekly summary</legend>
        <label class="check">
          <input v-model="settings.weeklySummaryEnabled" type="checkbox" />
          Email me once a week what the agents did
        </label>
        <div v-if="settings.weeklySummaryEnabled" class="schedule">
          <label>
            Day
            <select v-model="settings.weeklySummaryDay">
              <option v-for="(name, day) in DAYS" :key="day" :value="day">{{ name }}</option>
            </select>
          </label>
          <label>
            Time
            <input v-model="settings.weeklySummaryTime" type="time" required />
          </label>
        </div>
      </fieldset>
      <div class="actions">
        <button type="submit" :disabled="saving">Save</button>
        <button type="button" :disabled="testing" @click="sendTest">
          Send test alert
        </button>
      </div>
    </form>
  </section>
</template>

<style scoped>
.muted {
  color: #64748b;
}
.error {
  color: #b91c1c;
}
.ok {
  color: #047857;
}
.form {
  display: grid;
  gap: 0.75rem;
  max-width: 32rem;
}
label {
  display: grid;
  gap: 0.25rem;
  font-size: 0.9rem;
}
input,
select,
textarea {
  font: inherit;
  padding: 0.35rem 0.5rem;
  border: 1px solid #cbd5e1;
  border-radius: 4px;
}
fieldset {
  display: grid;
  gap: 0.75rem;
  border: 1px solid #cbd5e1;
  border-radius: 4px;
}
.check {
  display: flex;
  align-items: center;
}
.actions,
.schedule {
  display: flex;
  gap: 0.5rem;
}
</style>