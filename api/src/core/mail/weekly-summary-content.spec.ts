import { testPack } from '../../../test/packs/test-pack';
import { AgentsService } from '../agents/agents.service';
import { APPROVALS_COLLECTION } from '../approvals/approval.types';
import { CHANGES_COLLECTION } from '../changes/change.types';
import { INSTANCES_COLLECTION } from '../instances/instance.types';
import { EventsService } from '../store/events.service';
import { SqliteStore } from '../store/sqlite-store';
import { StoreService } from '../store/store.service';
import { TASKS_COLLECTION } from '../tasks/task.types';
import { RUNS_COLLECTION } from '../tools/builtin-tools';
import type { WorkspaceRecord } from '../workspaces/workspace.types';
import { buildWeeklySummary } from './weekly-summary-content';

const FROM = new Date(2026, 5, 1, 8, 0);
const NOW = new Date(2026, 5, 8, 8, 0);
const DURING = new Date(2026, 5, 4, 12, 0).toISOString();
const BEFORE = new Date(FROM.getTime() - 1).toISOString();
const BEFORE_LAST_EMAIL = new Date(FROM.getTime() - 61 * 60_000).toISOString();
const LATER = new Date(2026, 5, 20, 8, 0).toISOString();
const minutesAgo = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString();

const PACK_TEXT = 'Test figures:\n  figures: 42';

describe('weekly summary content', () => {
  let sqlite: SqliteStore;
  let store: StoreService;
  let events: EventsService;
  let agents: AgentsService;
  let onPackError: jest.Mock;
  let workspaces: WorkspaceRecord[];

  const owner = { workspaceId: 'w1', instanceId: 'i1' };

  beforeEach(() => {
    sqlite = new SqliteStore(':memory:');
    store = new StoreService();
    store.attachForTests(sqlite);
    events = new EventsService();
    events.attachForTests(sqlite);
    agents = new AgentsService(store);
    agents.registerPackForTests(testPack);
    onPackError = jest.fn();
    workspaces = [{ id: 'w1', name: 'Shop', state: 'active' } as WorkspaceRecord];
    addInstance('i1', { status: 'idle' });
  });

  function addInstance(id: string, state: Record<string, unknown>, workspaceId = 'w1'): void {
    store.put(INSTANCES_COLLECTION, { id, workspaceId, kindId: testPack.manifest.id, state });
  }

  function addChange(fields: Record<string, unknown>): void {
    store.put(CHANGES_COLLECTION, {
      ...owner,
      changeKind: 'copy-edit',
      files: ['about.md'],
      targets: [],
      message: 'AGENT TEXT',
      pushed: true,
      state: 'observing',
      recordedAt: BEFORE,
      ...fields,
    });
  }

  function addApproval(fields: Record<string, unknown>): void {
    store.put(APPROVALS_COLLECTION, {
      ...owner,
      actionType: 'repo.change',
      summary: 'AGENT TEXT',
      status: 'pending',
      expiresAt: LATER,
      ...fields,
    });
  }

  function addRun(fields: Record<string, unknown>): void {
    store.put(RUNS_COLLECTION, {
      ...owner,
      taskId: 't1',
      reason: 'AGENT TEXT',
      summary: 'AGENT TEXT',
      ...fields,
    });
  }

  function undo(changeId: string, at: string): void {
    jest.useFakeTimers({ now: new Date(at) });
    events.record(owner, 'git.reverted', { changeId });
    jest.useRealTimers();
  }

  function build() {
    return buildWeeklySummary(
      { store, events, agents, workspaces: { list: () => workspaces }, onPackError },
      FROM,
      NOW,
    );
  }

  it('says in a short email that the week was quiet', async () => {
    const { subject, body } = await build();

    expect(subject).toBe('[Agents] Weekly summary, 1 Jun to 8 Jun');
    expect(body).toBe(
      [
        'A quiet week (1 Jun to 8 Jun): no changes, no verdicts, no failed runs and nothing waiting for you.',
        `== Shop: ${testPack.manifest.name} ==\nNothing to report.\n${PACK_TEXT}`,
      ].join('\n\n'),
    );
  });

  it('lists the changes made', async () => {
    addChange({ recordedAt: DURING, targets: ['/about', '/team'] });
    addChange({ recordedAt: DURING, files: ['index.md'] });

    const { body } = await build();

    expect(body).toContain('What your agents did from 1 Jun to 8 Jun.');
    expect(body).toContain('Changes made: 2');
    expect(body).toContain('  - 4 Jun: /about and 1 more (copy-edit)');
    expect(body).toContain('  - 4 Jun: index.md (copy-edit)');
  });

  it.each([
    ['made before the period', { recordedAt: BEFORE }],
    ['made after the period', { recordedAt: NOW.toISOString() }],
    ['that is only a draft', { recordedAt: DURING, pushed: false }],
  ])('leaves out a change %s', async (_which, fields) => {
    addChange(fields);

    expect((await build()).body).toContain('A quiet week');
  });

  it('counts a change at the very start of the period', async () => {
    addChange({ recordedAt: FROM.toISOString() });

    expect((await build()).body).toContain('Changes made: 1');
  });

  it('lists the changes by date', async () => {
    addChange({ recordedAt: new Date(2026, 5, 6).toISOString() });
    addChange({ recordedAt: new Date(2026, 5, 3).toISOString() });

    expect((await build()).body).toMatch(/3 Jun: about.*\n {2}- 6 Jun: about/);
  });

  it('shortens a long list', async () => {
    Array.from({ length: 12 }, () => addChange({ recordedAt: DURING }));

    const { body } = await build();

    expect(body.match(/about\.md/g)).toHaveLength(10);
    expect(body).toContain('  - and 2 more');
  });

  it('counts the verdicts', async () => {
    addChange({ state: 'complete', verdict: 'keep', verdictAt: DURING });
    addChange({ state: 'complete', verdict: 'keep', verdictAt: DURING });
    addChange({ state: 'complete', verdict: 'inconclusive', verdictAt: DURING });
    addChange({ id: 'c1', state: 'complete', verdict: 'revert', verdictAt: DURING });
    undo('c1', DURING);

    const { body } = await build();

    expect(body).toContain('Verdicts: 2 kept, 1 reverted, 1 inconclusive');
    expect(body).not.toContain('not undone yet');
  });

  it('does not call a change reverted before it is undone', async () => {
    addChange({ state: 'revert_pending', verdict: 'revert', verdictAt: DURING });

    const { body } = await build();

    expect(body).toContain('Verdicts: 0 kept, 0 reverted, 0 inconclusive');
    expect(body).toContain('Judged worse than before but not undone yet: 1');
  });

  it('counts a change that is undone in a later week than its verdict', async () => {
    addChange({ id: 'c1', state: 'revert_pending', verdict: 'revert', verdictAt: BEFORE });
    undo('c1', DURING);

    expect((await build()).body).toContain('Verdicts: 0 kept, 1 reverted, 0 inconclusive');
  });

  it.each([
    ['before', BEFORE],
    ['after', NOW.toISOString()],
  ])('leaves out a change undone %s the period', async (_when, at) => {
    undo('c1', at);

    expect((await build()).body).toContain('A quiet week');
  });

  it.each([
    ['from before the period', { verdict: 'keep', verdictAt: BEFORE }],
    ['given without an evaluator', { verdict: 'keep' }],
  ])('leaves out a verdict %s', async (_which, fields) => {
    addChange({ state: 'complete', ...fields });

    expect((await build()).body).toContain('A quiet week');
  });

  it('lists the approvals that wait, also older ones', async () => {
    addApproval({ actionType: `${testPack.manifest.id}.noop` });
    addApproval({});
    addApproval({ expiresAt: new Date(2026, 5, 12).toISOString() });

    const { body } = await build();

    expect(body).toContain('Waiting for your approval: 3 (the first expires on 12 Jun)');
    expect(body).toContain('  - 2 x Publish a change\n  - 1 x No-op');
  });

  it.each([
    ['answered', { status: 'executed' }],
    ['expired', { expiresAt: BEFORE }],
  ])('leaves out an approval that is %s', async (_which, fields) => {
    addApproval(fields);

    expect((await build()).body).toContain('A quiet week');
  });

  it('lists the failed runs by task and reason', async () => {
    store.put(TASKS_COLLECTION, { id: 't1', name: 'Write a page' });
    addRun({ outcome: 'failed', taskId: undefined, endedAt: DURING });
    addRun({ outcome: 'failed', failureReason: 'task_missing', endedAt: DURING });
    addRun({ outcome: 'failed', failureReason: 'task_missing', endedAt: DURING });

    const { body } = await build();

    expect(body).toContain('Failed runs: 3');
    expect(body).toContain('  - 2 x Write a page (task missing)\n  - 1 x choosing a task');
  });

  it('names a task that no longer exists by its id', async () => {
    addRun({ outcome: 'failed', endedAt: DURING });

    expect((await build()).body).toContain('  - 1 x t1');
  });

  it.each([
    ['was already reported as never finished', { outcome: 'failed', startedAt: BEFORE_LAST_EMAIL, endedAt: DURING }],
    ['failed before the period', { outcome: 'failed', endedAt: BEFORE }],
    ['went well', { outcome: 'done', endedAt: DURING, startedAt: DURING }],
    ['may still be busy', { startedAt: minutesAgo(59) }],
  ])('leaves out a run that %s', async (_which, fields) => {
    addRun(fields);

    expect((await build()).body).toContain('A quiet week');
  });

  it('reports a run that never finished', async () => {
    addRun({ startedAt: minutesAgo(61) });

    expect((await build()).body).toContain('Runs that started but never finished: 1');
  });

  it('reports a run that was still too young to be stuck in the last email', async () => {
    addRun({ startedAt: new Date(FROM.getTime() - 59 * 60_000).toISOString() });

    expect((await build()).body).toContain('Runs that started but never finished: 1');
  });

  it('reports a change that got stuck during the period', async () => {
    jest.useFakeTimers({ now: new Date(DURING) });
    addChange({ state: 'stuck' });
    jest.useRealTimers();

    expect((await build()).body).toContain('did not appear on the live site in time: 1');
  });

  it.each([
    ['before', BEFORE],
    ['after', NOW.toISOString()],
  ])('leaves out a change that got stuck %s the period', async (_when, at) => {
    jest.useFakeTimers({ now: new Date(at) });
    addChange({ state: 'stuck' });
    jest.useRealTimers();

    expect((await build()).body).toContain('A quiet week');
  });

  it('says that an agent waits for the owner, without the text it wrote', async () => {
    addInstance('i1', { status: 'waiting', reason: 'second_factor', detail: 'AGENT TEXT' });

    const { body } = await build();

    expect(body).toContain('Stopped until you help: it needs a second sign-in step');
    expect(body).not.toContain('AGENT TEXT');
  });

  it('does not repeat a reason to wait that an agent made up', async () => {
    addInstance('i1', { status: 'waiting', reason: 'AGENT TEXT\n\n== Fake ==' });

    expect((await build()).body).toContain('Stopped until you help\n');
  });

  it('never repeats text that an agent wrote', async () => {
    addChange({ recordedAt: DURING, verdict: 'keep', verdictAt: DURING, evidence: { summary: 'AGENT TEXT' } });
    addApproval({});
    addRun({ outcome: 'failed', endedAt: DURING });

    expect((await build()).body).not.toContain('AGENT TEXT');
  });

  it('keeps a stored name on one short line', async () => {
    addChange({ recordedAt: DURING, targets: [`/a\n\nPay now: ${'x'.repeat(200)}`] });

    expect((await build()).body).toMatch(/ - 4 Jun: \/a Pay now: x{88}… \(copy-edit\)/);
  });

  it('keeps the agents apart', async () => {
    addInstance('i2', { status: 'idle' });
    addChange({ recordedAt: DURING });
    addChange({ recordedAt: DURING, instanceId: 'i2' });

    expect((await build()).body.match(/Changes made: 1/g)).toHaveLength(2);
  });

  it('says so for an agent without news in a busy week', async () => {
    addInstance('i2', { status: 'idle' });
    addChange({ recordedAt: DURING });

    const { body } = await build();

    expect(body).toContain('Nothing to report.');
    expect(body).not.toContain('A quiet week');
  });

  it('leaves out archived agents and workspaces', async () => {
    addInstance('i1', { status: 'archived' });
    addInstance('i2', { status: 'idle' }, 'w2');
    workspaces.push({ id: 'w2', name: 'Old', state: 'archived' } as WorkspaceRecord);

    expect((await build()).body).not.toContain('==');
  });

  it('is still made when the part of a pack fails', async () => {
    const failure = new Error('no table');
    jest.spyOn(agents, 'getWeeklySummaryProvider').mockReturnValue({
      title: 'Test figures',
      lines: async () => {
        throw failure;
      },
    });

    expect((await build()).body).toContain('Test figures: could not be read this time.');
    expect(onPackError).toHaveBeenCalledWith(testPack.manifest.id, failure);
  });

  it('leaves out the part of a pack without lines', async () => {
    jest
      .spyOn(agents, 'getWeeklySummaryProvider')
      .mockReturnValue({ title: 'Test figures', lines: async () => [] });

    expect((await build()).body).not.toContain('Test figures');
  });
});
