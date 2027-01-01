import type {
  IStoreService,
  PackActionExecutorContext,
  PackActionExecutorResult,
  PackToolContext,
  PackToolDefinition,
} from '../../../core/sdk';
import type { SeoDiscoveryProfile } from '../profile.types';
import {
  collectProof,
  isUsefulAnswer,
  SEO_NEWPAGE_ANSWERS_COLLECTION,
  SEO_NEWPAGE_PROOF_COLLECTION,
  suggestQuestions,
  type OwnerAnswer,
  type ProofItem,
  type ProofSnapshot,
  type SitePageSource,
} from './proof';
import { toPageHtml } from './page-files';
import { isSameTopic, topicKey } from './topic';

export const SEO_NEWPAGE_QUESTION_ACTION = 'newPageQuestion' as const;

const APPROVALS_COLLECTION = 'approvals';
const WRITE_NEW_PAGE_TASK = '.write_new_page';
const MAX_QUESTIONS = 5;
const MIN_QUESTION = 15;
const MAX_QUESTION = 400;
/** Tool results are cut at 2,000 characters; ids lost there could not be cited. */
const MAX_LISTED_CHARS = 1100;
const MAX_LISTED_TEXT = 140;
const MAX_FULL_TEXT = 1200;

export interface NewPageQuestionDraft {
  topicKey: string;
  queries: string[];
  topic: string;
  questions: string[];
  /** Existing page to improve when the owner has nothing to add. */
  improvePage?: string;
}

const topicProperties = {
  queries: {
    type: 'array',
    items: { type: 'string', minLength: 1 },
    minItems: 1,
  },
  bestPage: { type: 'string' },
};

function questionApprovals(store: IStoreService, instanceId: string) {
  return store
    .find(APPROVALS_COLLECTION, {
      filters: [{ path: 'instanceId', op: 'eq', value: instanceId }],
    })
    .filter((row) =>
      String(row.actionType).endsWith(`.${SEO_NEWPAGE_QUESTION_ACTION}`),
    );
}

/** An unanswered question stays `pending` in the store until the queue is next opened. */
function isOpen(row: Record<string, unknown>): boolean {
  const expiresAt = Date.parse(String(row.expiresAt ?? ''));
  return row.status === 'pending' && !(expiresAt <= Date.now());
}

/** `write_new_page` waits while a question is open; other tasks go on. */
export function newPageQuestionEligibility(ctx: {
  store: IStoreService;
  instanceId: string;
  taskId: string;
}): boolean {
  if (!ctx.taskId.endsWith(WRITE_NEW_PAGE_TASK)) {
    return true;
  }
  return !questionApprovals(ctx.store, ctx.instanceId).some(isOpen);
}

async function loadSitePages(ctx: PackToolContext): Promise<SitePageSource[]> {
  const profile = ctx.profile?.seoDiscovery?.value as
    | SeoDiscoveryProfile
    | undefined;
  const read = ctx.services?.readCommittedFile;
  if (!read) {
    return [];
  }
  const pages: SitePageSource[] = [];
  for (const page of profile?.pages ?? []) {
    for (const file of page.sourceFiles) {
      const source = await read(file);
      const html = source === null ? null : toPageHtml(file, source);
      if (html !== null) {
        pages.push({ path: page.path, source: html });
      }
    }
  }
  return pages;
}

type Topic = Pick<ProofSnapshot, 'topicKey' | 'queries'>;

function loadAnswers(ctx: PackToolContext, topic: Topic): OwnerAnswer[] {
  return ctx.store
    .find(SEO_NEWPAGE_ANSWERS_COLLECTION, {
      filters: [{ path: 'instanceId', op: 'eq', value: ctx.instanceId }],
    })
    .filter((row) => isSameTopic(topic, row as unknown as Topic))
    .map((row) => ({
      question: String(row.question ?? ''),
      answer: String(row.answer ?? ''),
    }));
}

/** One item in full, in parts when it does not fit a tool result. */
function readItem(items: ProofItem[], id: string, offset: number) {
  const item = items.find((row) => row.id === id);
  if (!item) {
    throw new Error(`No proof ${id} for these queries`);
  }
  const next = offset + MAX_FULL_TEXT;
  return {
    id,
    kind: item.kind,
    from: item.from.slice(0, MAX_LISTED_TEXT),
    text: item.text.slice(offset, next),
    ...(next < item.text.length ? { nextOffset: next } : {}),
  };
}

function listItems(items: ProofItem[], offset: number) {
  const listed: ProofItem[] = [];
  let chars = 0;
  for (const item of items.slice(offset)) {
    const text =
      item.text.length > MAX_LISTED_TEXT
        ? `${item.text.slice(0, MAX_LISTED_TEXT)}…`
        : item.text;
    const row = { ...item, text, from: item.from.slice(0, MAX_LISTED_TEXT) };
    chars += JSON.stringify(row).length;
    if (listed.length > 0 && chars > MAX_LISTED_CHARS) {
      break;
    }
    listed.push(row);
  }
  const next = offset + listed.length;
  return { proof: listed, ...(next < items.length ? { nextOffset: next } : {}) };
}

function readTopic(input: Record<string, unknown>) {
  const queries = (input.queries as string[]).map(String);
  return {
    queries,
    key: topicKey(queries),
    topic: queries[0] ?? '',
    bestPage: typeof input.bestPage === 'string' ? input.bestPage : undefined,
  };
}

function requireRunId(ctx: PackToolContext): string {
  if (!ctx.runId) {
    throw new Error('This tool needs an active pass');
  }
  return ctx.runId;
}

function snapshotId(ctx: PackToolContext, key: string): string {
  return `${requireRunId(ctx)}:${key}`;
}

function readSnapshot(ctx: PackToolContext, key: string): ProofSnapshot | null {
  return ctx.store.get(
    SEO_NEWPAGE_PROOF_COLLECTION,
    snapshotId(ctx, key),
  ) as unknown as ProofSnapshot | null;
}

/** The input schema is a hint for the agent; it is not checked before the call. */
function readQuestions(input: Record<string, unknown>): string[] {
  const questions = Array.isArray(input.questions)
    ? input.questions.map((question) => String(question).trim())
    : [];
  if (
    questions.length > MAX_QUESTIONS ||
    questions.some(({ length }) => length < MIN_QUESTION || length > MAX_QUESTION)
  ) {
    throw new Error(
      `Ask at most ${MAX_QUESTIONS} questions of ${MIN_QUESTION} to ${MAX_QUESTION} characters`,
    );
  }
  return questions;
}

export const newPageProofTools: PackToolDefinition[] = [
  {
    name: 'newpage_proof',
    description:
      'Collect the real proof for a topic (projects, photos, testimonials, prices, FAQs and facts already on the site, and owner answers) before writing. Says write or ask_owner. Cite the proof ids in git.propose claims. Texts ending in … are cut: pass id to read one in full before quoting it.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        ...topicProperties,
        offset: { type: 'integer', minimum: 0, default: 0 },
        id: { type: 'string', minLength: 1 },
      },
      required: ['queries'],
    },
    handler: async (ctx, input) => {
      const { queries, key, topic, bestPage } = readTopic(input);
      const offset = Number(input.offset ?? 0);
      if (typeof input.id === 'string' || offset > 0) {
        // The next part of a list that this pass already made.
        const known = readSnapshot(ctx, key);
        if (known) {
          return typeof input.id === 'string'
            ? readItem(known.items, input.id, offset)
            : { found: known.items.length, ...listItems(known.items, offset) };
        }
      }
      const { items, enough } = collectProof({
        queries,
        pages: await loadSitePages(ctx),
        answers: loadAnswers(ctx, { topicKey: key, queries }),
      });
      const snapshot: ProofSnapshot = { topicKey: key, queries, items, enough };
      ctx.store.put(SEO_NEWPAGE_PROOF_COLLECTION, {
        id: snapshotId(ctx, key),
        runId: requireRunId(ctx),
        ...snapshot,
      });
      if (typeof input.id === 'string') {
        return readItem(items, input.id, offset);
      }
      return {
        next: enough ? 'write' : 'ask_owner',
        ...(enough
          ? {}
          : {
              questions: suggestQuestions(topic, items),
              ...(bestPage ? { orImprovePage: bestPage } : {}),
            }),
        found: items.length,
        ...listItems(items, offset),
      };
    },
  },
  {
    name: 'newpage_ask_owner',
    description:
      'Ask the owner specific questions when seo.newpage_proof says ask_owner. The answers become proof on a later pass. Never write the page in the same pass.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        ...topicProperties,
        questions: {
          type: 'array',
          items: { type: 'string', minLength: MIN_QUESTION, maxLength: MAX_QUESTION },
          minItems: 1,
          maxItems: MAX_QUESTIONS,
        },
      },
      required: ['queries'],
    },
    handler: async (ctx, input) => {
      const { queries, key, topic, bestPage } = readTopic(input);
      const snapshot = readSnapshot(ctx, key);
      if (!snapshot) {
        throw new Error('Call seo.newpage_proof for these queries first');
      }
      if (snapshot.enough) {
        return { status: 'not_needed', detail: 'There is enough proof to write.' };
      }
      const improve = bestPage ? { orImprovePage: bestPage } : {};
      const earlier = questionApprovals(ctx.store, ctx.instanceId).filter(
        (row) =>
          isSameTopic({ topicKey: key, queries }, row.draft as NewPageQuestionDraft),
      );
      if (earlier.some(isOpen)) {
        return { status: 'waiting_for_owner', ...improve };
      }
      const answers = loadAnswers(ctx, { topicKey: key, queries });
      if (
        earlier.some((row) => row.status === 'rejected') ||
        // The owner answered, and said only that there is nothing.
        (answers.length > 0 && !answers.some((row) => isUsefulAnswer(row.answer)))
      ) {
        return {
          status: 'declined',
          detail: 'The owner has no proof for this topic. Choose another one.',
          ...improve,
        };
      }
      const asked = new Set(
        earlier
          .filter((row) => row.status === 'approved' || row.status === 'executed')
          .flatMap((row) => (row.draft as NewPageQuestionDraft).questions),
      );
      const custom = readQuestions(input).filter((question) => !asked.has(question));
      if (asked.size > 0 && custom.length === 0) {
        return {
          status: 'already_asked',
          detail:
            'The owner answered, and it is still too little. Ask something new, or choose another topic.',
          ...improve,
        };
      }
      if (!ctx.services?.requestApproval) {
        throw new Error('Approvals are not available');
      }
      const draft: NewPageQuestionDraft = {
        topicKey: key,
        queries,
        topic,
        questions:
          custom.length > 0 ? custom : suggestQuestions(topic, snapshot.items),
        ...(bestPage ? { improvePage: bestPage } : {}),
      };
      const { approvalId } = ctx.services.requestApproval({
        actionTypeId: SEO_NEWPAGE_QUESTION_ACTION,
        summary: `Questions before writing a page about "${topic}"`,
        draft: { ...draft },
      });
      return { status: 'asked', approvalId, ...improve };
    },
  },
];

/** Stores the owner's answers, so the next proof check finds them. */
export async function saveOwnerAnswers(
  ctx: PackActionExecutorContext,
): Promise<PackActionExecutorResult> {
  const draft = ctx.draft as unknown as NewPageQuestionDraft & {
    answers?: unknown;
  };
  const answers = Array.isArray(draft.answers) ? draft.answers : [];
  const given = draft.questions.flatMap((question, index) => {
    const answer = String(answers[index] ?? '').trim();
    return answer ? [{ question, answer }] : [];
  });
  if (given.length === 0) {
    return { ok: false, detail: `No answers given about "${draft.topic}"` };
  }
  for (const row of given) {
    ctx.store.put(SEO_NEWPAGE_ANSWERS_COLLECTION, {
      workspaceId: ctx.workspaceId,
      instanceId: ctx.instanceId,
      topicKey: draft.topicKey,
      queries: draft.queries,
      topic: draft.topic,
      ...row,
    });
  }
  return { ok: true };
}
