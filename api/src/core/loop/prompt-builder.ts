import type { TaskRecord } from '../tasks/task.types';
import { findLastRunForTask } from './eligibility';
import type { IStoreService } from '../store/store.service.interface';
import {
  MIN_SUMMARY_PROVIDER_CHARS,
  SUMMARY_CHAR_BUDGET,
  type SummaryProviderEntry,
} from './loop.types';

export interface PassPromptInput {
  rolePrompt: string;
  eligibleTasks: TaskRecord[];
  store: IStoreService;
  instanceId: string;
  providers: SummaryProviderEntry[];
}

export async function buildPassPrompt(input: PassPromptInput): Promise<string> {
  const sections: string[] = [];

  sections.push('# Role');
  sections.push(input.rolePrompt.trim());

  sections.push('# Eligible tasks');
  for (const task of input.eligibleTasks) {
    const last = findLastRunForTask(input.store, task.id, input.instanceId);
    const lastLine = last?.endedAt
      ? `Last run: ${last.outcome ?? 'unknown'} at ${last.endedAt}${last.summary ? ` — ${last.summary}` : ''}`
      : 'Last run: none';
    sections.push(`- ${task.id} (${task.name}): ${lastLine}`);
  }

  const summaryBody = await assembleSummarySections(input.providers);
  if (summaryBody) {
    sections.push('# Data summary');
    sections.push(summaryBody);
  }

  sections.push(
    'Choose exactly one eligible task. Call task.choose with taskId and a reason citing the data above.',
  );

  let prompt = sections.join('\n\n');
  if (prompt.length > SUMMARY_CHAR_BUDGET + 4000) {
    prompt = prompt.slice(0, SUMMARY_CHAR_BUDGET + 4000);
  }
  return prompt;
}

export async function assembleSummarySections(
  providers: SummaryProviderEntry[],
): Promise<string> {
  if (providers.length === 0) {
    return '';
  }

  const budget = SUMMARY_CHAR_BUDGET;
  const minEach = Math.min(
    MIN_SUMMARY_PROVIDER_CHARS,
    Math.floor(budget / providers.length),
  );
  const sections: { id: string; title: string; text: string }[] = [];

  for (const provider of providers) {
  const raw = (await provider.summarize()).trim();
    sections.push({
      id: provider.id,
      title: provider.title,
      text: raw || '(empty)',
    });
  }

  let remaining = budget;
  const sized: string[] = [];

  for (let i = 0; i < sections.length; i += 1) {
    const section = sections[i];
    const isLast = i === sections.length - 1;
    const allowance = isLast
      ? remaining
      : Math.max(minEach, Math.floor(remaining / (sections.length - i)));
    const slice = section.text.slice(0, allowance);
    remaining -= slice.length + section.title.length + 4;
    sized.push(`## ${section.title}\n${slice}`);
  }

  return sized.join('\n\n').slice(0, budget);
}