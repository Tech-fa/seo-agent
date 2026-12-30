jest.setTimeout(120_000);

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createBareOriginFixture } from '../../../../test/fixtures/git/repo-harness';
import { createMailServiceStub } from '../../../../test/fixtures/mail-services-stub';
import { createGitServiceForTests } from '../../../../test/git-service-factory';
import { AgentsService } from '../../../core/agents/agents.service';
import type { RepoChangeDraft } from '../../../core/approvals/approval.types';
import { ApprovalsService } from '../../../core/approvals/approvals.service';
import { EventsService } from '../../../core/store/events.service';
import { SqliteStore } from '../../../core/store/sqlite-store';
import { StoreService } from '../../../core/store/store.service';
import { PassContextStore } from '../../../core/tools/pass-context.store';
import { ToolsService } from '../../../core/tools/tools.service';
import seoPack from '../index';
import * as claimsModule from './claims';
import { checkNewPageProofGate } from './proof-gate';
import type { NewPageQuestionDraft } from './proof-tools';

const INSTANCE = 'inst-seo';
const TASK = 'write_new_page';
const TOPIC = { queries: ['widget sizing', 'widget sizing guide'], bestPage: '/about' };
const PAGE_URL = 'https://www.example.com/new/widget-sizing';
const PROOF_HTML =
  '<blockquote>The widget sizing visit saved us a week. Omar K.</blockquote><p>We did 31 widget sizing visits in 2025.</p>';
const TOOLS = ['seo.newpage_proof', 'seo.newpage_ask_owner', 'git.propose'];

function setup(options: { aboutHtml?: string; approvalMode?: 'auto' | 'approve' } = {}) {
  const fx = createBareOriginFixture();
  const root = fx.cloneDir;
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: 'pipe' });
  const html = (title: string, body: string) =>
    `<html><head><title>${title}</title><meta name="description" content="${title}"></head><body><h1>${title}</h1>${body}</body></html>`;
  mkdirSync(join(root, 'pages'));
  const write = (file: string, content: string) => writeFileSync(join(root, file), content);
  write('about.html', html('About', options.aboutHtml ?? '<p>We like widgets.</p>'));
  write('pages/contact.html', html('Contact', '<p>Write to us.</p>'));
  write('sitemap.xml', '<urlset></urlset>');
  git('add', '.');
  git('commit', '-m', 'site');
  git('push');

  const dir = mkdtempSync(join(tmpdir(), 'proof-flow-'));
  const sqlite = new SqliteStore(join(dir, 'store.sqlite'));
  const store = new StoreService();
  store.attachForTests(sqlite);
  const events = new EventsService();
  events.attachForTests(sqlite);
  const agents = new AgentsService(store);
  agents.registerPackForTests(seoPack);
  const gitService = createGitServiceForTests(agents, events, store);
  const mail = createMailServiceStub() as never;
  const approvals = new ApprovalsService(store, events, agents, mail, gitService);
  const passContext = new PassContextStore();
  const files = ['about.html', 'pages/contact.html', 'pages/sizing.html', 'pages/a-table.html', 'pages/404.html'];
  store.put('workspaces', { id: 'ws', realPath: root });
  store.put('instances', {
    id: INSTANCE,
    workspaceId: 'ws',
    kindId: 'seo',
    settings: { approvalModes: { 'repo.change': options.approvalMode ?? 'approve' } },
    state: { status: 'running', taskId: `seo.${TASK}` },
    budgetCounters: {},
    profile: {
      seoDiscovery: {
        value: {
          pages: [
            { path: '/about', sourceFiles: ['about.html'] },
            { path: '/contact', sourceFiles: ['pages/contact.html'] },
            { path: '/new/widget-sizing', sourceFiles: ['pages/sizing.html'] },
          ],
          sources: {
            titles: files, meta: files, canonical: [], jsonld: [], links: files, sitemap: ['sitemap.xml'],
          },
        },
      },
    },
  });
  const tools = new ToolsService(
    store, events, agents,
    { get: (id: string) => store.get('instances', id) } as never,
    {} as never, passContext, {} as never, gitService, {} as never, mail, approvals,
  );
  tools.onModuleInit();

  const startPass = (runId: string) => {
    tools.beginPass(INSTANCE, runId, TOOLS);
    void passContext.beginChoice(INSTANCE, runId, []);
    passContext.markTaskPhase(INSTANCE);
    Object.assign(passContext.get(INSTANCE)!, {
      workspacePath: root, publishBranch: 'main', buildCommand: 'true',
      originUrl: fx.originUrl, taskId: `seo.${TASK}`,
    });
  };
  const call = async (name: string, args: Record<string, unknown>) => {
    const result = await tools.callToolForToken(tools.getSessionToken(INSTANCE), { name, arguments: args });
    const text = result.content[0]!.text;
    return (result.isError ? { error: text } : JSON.parse(text)) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  };
  const writePage = (body = '', title = 'Widget sizing handbook', heading = title) => {
    const words = Array.from({ length: 320 }, (_, i) => `word${String.fromCharCode(97 + (i % 26))}${'x'.repeat(i % 17)}`).join(' ');
    write('pages/sizing.html', html(title, `<p>${words}</p>${body}`).replace(/<h1>.*<\/h1>/, `<h1>${heading}</h1>`));
    write('sitemap.xml', `<urlset><loc>${PAGE_URL}</loc></urlset>`);
    const link = '<a href="/new/widget-sizing">Widget sizing</a>';
    write('about.html', html('About', (options.aboutHtml ?? '<p>We like widgets.</p>') + link));
    write('pages/contact.html', html('Contact', `<p>Write to us.</p>${link}`));
  };
  const propose = (claims?: { text: string; source?: string }[], change: Record<string, unknown> = {}) =>
    call('git.propose', { summary: 'Add sizing page', kind: 'newPage', targets: [PAGE_URL], claims, ...change });
  const claimsOn = (approvalId: string) =>
    (approvals.get(approvalId)!.draft as RepoChangeDraft).claims!;
  const eligible = () =>
    seoPack.eligibilityRules!.every(
      (rule) =>
        rule.check({ store, workspaceId: 'ws', instanceId: INSTANCE, taskId: `seo.${TASK}` }) === true,
    );
  startPass('run-1');
  return {
    root, git, write, store, approvals, passContext, startPass, call, writePage, propose, eligible, claimsOn,
    dispose: () => {
      fx.dispose();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

describe('new page with real proof', () => {
  let t: ReturnType<typeof setup>;
  afterEach(() => t.dispose());

  it('turns a topic without proof into a question, then writes from the answers', async () => {
    t = setup();
    const check = await t.call('seo.newpage_proof', TOPIC);
    expect(check).toMatchObject({ next: 'ask_owner', found: 0, orImprovePage: '/about' });
    expect(check.questions).toHaveLength(4);

    t.writePage();
    const refused = await t.propose();
    expect(refused.refusal.ruleId).toBe('seo.newpage-missing-proof');
    expect(existsSync(join(t.root, 'pages/sizing.html'))).toBe(false);
    expect(t.approvals.listPending()).toHaveLength(0);

    expect(t.eligible()).toBe(true);
    expect(await t.call('seo.newpage_ask_owner', TOPIC)).toMatchObject({ status: 'asked' });
    expect(t.passContext.consumeNeedsApproval(INSTANCE)).toBe(true);
    const [question] = t.approvals.listPending();
    expect(question!.actionType).toBe('seo.newPageQuestion');
    const draft = question!.draft as unknown as NewPageQuestionDraft;
    expect(draft).toMatchObject({ topic: 'widget sizing', improvePage: '/about' });
    expect(draft.questions).toEqual(check.questions);
    expect(t.eligible()).toBe(false);
    expect(await t.call('seo.newpage_ask_owner', TOPIC)).toMatchObject({ status: 'waiting_for_owner' });
    expect(t.approvals.listPending()).toHaveLength(1);

    await t.approvals.approve(question!.id, {
      answers: ['We sized 12 widgets for a bakery in May.', '', ' It costs $90 per visit. '],
    });
    const [executed] = await t.approvals.executeApprovedForInstance(INSTANCE);
    expect(executed!.status).toBe('executed');
    expect(t.eligible()).toBe(true);

    t.startPass('run-2');
    const again = await t.call('seo.newpage_proof', TOPIC);
    expect(again).toMatchObject({ next: 'write', found: 2 });
    expect(again.proof.map((p: { text: string; from: string }) => [p.text, p.from])).toEqual([
      ['We sized 12 widgets for a bakery in May.', draft.questions[0]],
      ['It costs $90 per visit.', draft.questions[2]],
    ]);
    expect(await t.call('seo.newpage_ask_owner', TOPIC)).toMatchObject({ status: 'not_needed' });
    expect(await t.call('seo.newpage_proof', { queries: ['gadget polishing'] })).toMatchObject({ found: 0 });
    t.writePage('<p>We sized 12 widgets for a bakery in May.</p>');
    expect(
      await t.propose([{ text: 'We sized 12 widgets for a bakery in May.', source: again.proof[0].id }]),
    ).toMatchObject({ status: 'pending_approval' });
  });

  it('puts each claim with its source on the approval and marks those without', async () => {
    t = setup({ aboutHtml: PROOF_HTML });
    const check = await t.call('seo.newpage_proof', TOPIC);
    expect(check).toMatchObject({ next: 'write', found: 2 });
    expect(check.questions).toBeUndefined();
    t.writePage('<p>We did 31 widget sizing visits in 2025.</p><p>We won 5 awards.</p><p>Our team is certified.</p>');
    const result = await t.propose([
      { text: 'We did 31 widget sizing visits in 2025.', source: check.proof[1].id },
      { text: 'We won 5 awards.' },
    ]);
    const draft = t.approvals.get(result.approvalId)!.draft as RepoChangeDraft;
    expect(draft.claims).toEqual([
      expect.objectContaining({ status: 'sourced', sourceKind: 'fact', sourceFrom: '/about' }),
      { text: 'We won 5 awards.', status: 'no_source' },
      { text: 'Our team is certified.', status: 'not_listed' },
    ]);
    await t.approvals.approve(result.approvalId);
    const [executed] = await t.approvals.executeApprovedForInstance(INSTANCE);
    expect(executed!.status).toBe('executed');
  });

  it.each([
    [['No', 'None', 'No', 'No']],
    [['No, sorry', 'We do not have any', '', '']],
    [['I have never done this', 'nothing yet', '', '']],
  ])('leaves the topic when the owner only says no: %j', async (answers) => {
    t = setup();
    await t.call('seo.newpage_proof', TOPIC);
    await t.call('seo.newpage_ask_owner', TOPIC);
    await t.approvals.approve(t.approvals.listPending()[0]!.id, { answers });
    await t.approvals.executeApprovedForInstance(INSTANCE);
    t.startPass('run-2');
    expect(await t.call('seo.newpage_proof', TOPIC)).toMatchObject({ next: 'ask_owner', found: 0 });
    t.writePage();
    expect((await t.propose()).refusal.ruleId).toBe('seo.newpage-missing-proof');
    expect(
      await t.call('seo.newpage_ask_owner', { ...TOPIC, questions: ['Which widgets did you size last year?'] }),
    ).toMatchObject({ status: 'declined' });
    expect(t.approvals.listPending()).toHaveLength(0);
  });

  it('refuses questions that are too many or too short', async () => {
    t = setup();
    await t.call('seo.newpage_proof', TOPIC);
    const ask = (questions: string[]) => t.call('seo.newpage_ask_owner', { ...TOPIC, questions });
    expect((await ask(Array.from({ length: 6 }, (_, i) => `Which widget was number ${i}?`))).error).toContain('at most 5');
    expect((await ask(['Why?'])).error).toContain('at most 5');
    expect((await ask([`Which widget ${'x'.repeat(400)}?`])).error).toContain('at most 5');
    expect(t.approvals.listPending()).toHaveLength(0);
  });

  it('names a page that this change leaves alone as a source', async () => {
    t = setup({ aboutHtml: PROOF_HTML });
    t.write('pages/a-table.html', '<html><head><title>Awards</title></head><body><p>We won 77 national awards.</p></body></html>');
    t.git('add', '.');
    t.git('commit', '-m', 'awards');
    t.git('push');
    const instance = t.store.get('instances', INSTANCE) as unknown as {
      profile: { seoDiscovery: { value: { pages: unknown[] } } };
    };
    instance.profile.seoDiscovery.value.pages.push({ path: '/awards', sourceFiles: ['pages/a-table.html'] });
    t.store.put('instances', instance as never);
    await t.call('seo.newpage_proof', TOPIC);
    t.writePage('<p>We won 77 national awards.</p>');
    const { approvalId } = await t.propose();
    expect(t.claimsOn(approvalId)).toContainEqual(expect.objectContaining({ status: 'sourced', sourceFrom: '/awards' }));
  });

  it('refuses a change called a new page when no page can be found in it', () => {
    t = setup();
    const check = (proposeChangeKind: string) =>
      checkNewPageProofGate({
        workspacePath: t.root,
        diff: '',
        entries: [{ path: 'sitemap.xml', change: 'modified' }],
        guardSupplement: { runId: 'run-1', proposeChangeKind, proposeTargets: [PAGE_URL] },
      } as never);
    expect(check('newPage')).toBe(false);
    expect(check('pageChange')).toBe(true);
  });

  it('does not name a file outside git as a source', async () => {
    t = setup({ aboutHtml: PROOF_HTML });
    // Ignored by git, but listed in the profile as the source of a page.
    t.write('.git/info/exclude', 'pages/a-table.html');
    t.write('pages/a-table.html', '<p>We won 77 national awards.</p>');
    const instance = t.store.get('instances', INSTANCE) as unknown as {
      profile: { seoDiscovery: { value: { pages: unknown[] } } };
    };
    instance.profile.seoDiscovery.value.pages.push({ path: '/x', sourceFiles: ['pages/a-table.html'] });
    t.store.put('instances', instance as never);
    await t.call('seo.newpage_proof', TOPIC);
    t.writePage('<p>We won 77 national awards.</p>');
    const { approvalId } = await t.propose();
    expect(t.claimsOn(approvalId)).toContainEqual({ text: 'We won 77 national awards.', status: 'not_listed' });
  });

  it('does not accept uncommitted edits as proof', async () => {
    t = setup();
    t.write('about.html', `<html><body>${PROOF_HTML}</body></html>`);
    expect(await t.call('seo.newpage_proof', TOPIC)).toMatchObject({ next: 'ask_owner', found: 0 });
  });

  it('needs proof from this pass, about the topic of the page', async () => {
    t = setup({
      aboutHtml: `${PROOF_HTML}<blockquote>Gadget polishing made our shop shine.</blockquote><p>We did 8 gadget polishing jobs.</p>`,
    });
    await t.call('seo.newpage_proof', TOPIC);
    t.startPass('run-2');
    t.writePage();
    expect((await t.propose()).refusal.ruleId).toBe('seo.newpage-missing-proof');
    expect(await t.call('seo.newpage_proof', { queries: ['gadget polishing'] })).toMatchObject({ next: 'write' });
    t.writePage();
    expect((await t.propose()).refusal.ruleId).toBe('seo.newpage-missing-proof');
  });

  it('is not satisfied by proof for another topic that the page only mentions', async () => {
    t = setup({
      aboutHtml: '<blockquote>Gadget polishing made our shop shine.</blockquote><p>We did 8 gadget polishing jobs.</p>',
    });
    expect(await t.call('seo.newpage_proof', TOPIC)).toMatchObject({ next: 'ask_owner' });
    expect(await t.call('seo.newpage_proof', { queries: ['gadget polishing'] })).toMatchObject({ next: 'write' });
    t.writePage('<p>See also our gadget polishing page.</p>');
    expect((await t.propose()).refusal.ruleId).toBe('seo.newpage-missing-proof');
    // Naming both topics in the title does not help while one of them has no proof.
    t.writePage('', 'Widget sizing and gadget polishing');
    expect((await t.propose()).refusal.ruleId).toBe('seo.newpage-missing-proof');
  });

  it.each([
    ['title', 'Handbook about gadget polishing', 'Widget sizing'],
    ['H1', 'Widget sizing', 'Handbook about gadget polishing'],
  ])('reads the topic from the %s too', async (_, title, heading) => {
    t = setup({ aboutHtml: PROOF_HTML });
    await t.call('seo.newpage_proof', TOPIC);
    await t.call('seo.newpage_proof', { queries: ['gadget polishing'] });
    t.writePage('', title, heading);
    expect((await t.propose()).refusal.ruleId).toBe('seo.newpage-missing-proof');
  });

  it('refuses a new page without proof whatever the change is called', async () => {
    t = setup();
    await t.call('seo.newpage_proof', TOPIC);
    t.writePage();
    expect((await t.propose([], { kind: 'pageChange' })).refusal.ruleId).toBe('seo.newpage-missing-proof');
  });

  it('accepts a part of a page next to a proven page', async () => {
    t = setup({ aboutHtml: PROOF_HTML });
    await t.call('seo.newpage_proof', TOPIC);
    await t.call('seo.newpage_proof', { queries: ['how to do it'] });
    t.writePage();
    t.write('pages/a-table.html', '<div>Small and large, 500 sold</div>');
    const result = await t.propose();
    expect(result).toMatchObject({ status: 'pending_approval' });
    expect(t.claimsOn(result.approvalId).map((claim) => claim.text)).toEqual(['Small and large, 500 sold']);
  });

  it('shows a 404 page to the owner without asking for proof, unless it is called a new page', async () => {
    t = setup({ approvalMode: 'auto' });
    const add = () => t.write('pages/404.html', '<html><head><title>Not found</title></head><body><h1>Not found</h1></body></html>');
    add();
    expect((await t.propose()).ok).toBe(false);
    add();
    expect(await t.propose([], { kind: 'pageChange', targets: ['/404'] })).toMatchObject({ status: 'pending_approval' });
  });

  it('does not take an existing file for a new page because the agent names it', async () => {
    t = setup({ approvalMode: 'auto' });
    t.write('pages/contact.html', '<html><head><title>Contact</title><meta name="description" content="Contact"></head><body><h1>Contact</h1><p>Write or call us.</p></body></html>');
    expect(
      await t.propose([], { kind: 'pageChange', targets: ['about.html', 'pages/contact.html'] }),
    ).toMatchObject({ ok: true, pushed: true });
  });

  it('leaves a clean work tree when a guard rule breaks on a page', async () => {
    t = setup({ aboutHtml: PROOF_HTML });
    await t.call('seo.newpage_proof', TOPIC);
    t.writePage(`${'<div>'.repeat(6000)}deep${'</div>'.repeat(6000)}`);
    expect(await t.propose()).toMatchObject({ ok: false });
    expect(t.git('status', '--porcelain')).toBe('');
  });

  it('leaves a change that adds no page alone', async () => {
    t = setup({ approvalMode: 'auto' });
    t.write('about.html', '<html><head><title>About</title></head><body><h1>About</h1><p>We like widgets a lot.</p></body></html>');
    expect(
      await t.propose([], { kind: 'pageChange', targets: ['/about'] }),
    ).toMatchObject({ ok: true, pushed: true });
  });

  it('checks the new page even when an existing page is named first', async () => {
    t = setup({ aboutHtml: PROOF_HTML });
    await t.call('seo.newpage_proof', TOPIC);
    t.writePage();
    t.write('pages/sizing.html', '<html><head><title>Widget sizing</title></head><body><h1>Widget sizing</h1></body></html>');
    const targets = ['https://www.example.com/about', PAGE_URL];
    expect((await t.propose([], { targets })).refusal.ruleId).toBe('seo.newpage-quality-gate');
  });

  it('always shows a new page to the owner, even when changes need no approval', async () => {
    t = setup({ aboutHtml: PROOF_HTML, approvalMode: 'auto' });
    const { proof } = await t.call('seo.newpage_proof', TOPIC);
    t.writePage('<p>We did 31 widget sizing visits in 2025.</p>');
    const held = await t.propose([{ text: 'We did 31 widget sizing visits in 2025.', source: proof[1].id }]);
    expect(held).toMatchObject({ status: 'pending_approval' });
    expect(t.claimsOn(held.approvalId).map((claim) => claim.status)).toEqual(['sourced']);
    expect(t.git('log', 'origin/main', '--format=%s')).not.toContain('sizing page');
  });

  it('checks what the change adds to other pages, and names files it cannot read', async () => {
    t = setup({ aboutHtml: PROOF_HTML });
    await t.call('seo.newpage_proof', TOPIC);
    t.writePage('<p>{{ price }}</p>');
    t.write('pages/contact.html', '<html><head><title>Contact</title><meta name="description" content="Contact"></head><body><h1>Contact</h1><p>Write to us.</p><a href="/new/widget-sizing">Widget sizing</a><blockquote>Best crew in Canada, 500 projects done. Bob</blockquote></body></html>');
    const result = await t.propose();
    expect(t.claimsOn(result.approvalId)).toEqual([
      { text: 'Best crew in Canada, 500 projects done. Bob', status: 'not_listed' },
      { text: 'pages/sizing.html', status: 'not_checked' },
    ]);
  });

  it('credits words that a page had before this change also edited it', async () => {
    t = setup({ aboutHtml: `${PROOF_HTML}<p>Licensed and insured since 1998</p>` });
    await t.call('seo.newpage_proof', TOPIC);
    t.writePage('<p>Licensed and insured since 1998</p>');
    const result = await t.propose();
    expect(t.claimsOn(result.approvalId)).toEqual([
      expect.objectContaining({ status: 'sourced', sourceKind: 'site', sourceFrom: '/about' }),
    ]);
  });

  it('uses the proof of every topic the page is about', async () => {
    t = setup({
      aboutHtml: `${PROOF_HTML}<blockquote>Gadget polishing made our shop shine.</blockquote><p>We did 8 gadget polishing jobs.</p>`,
    });
    const gadgets = await t.call('seo.newpage_proof', { queries: ['gadget polishing'] });
    const widgets = await t.call('seo.newpage_proof', TOPIC);
    t.writePage('<p>We did 31 widget sizing visits in 2025.</p><p>We did 8 gadget polishing jobs.</p>', 'Widget sizing and gadget polishing');
    const result = await t.propose([
      { text: 'We did 31 widget sizing visits in 2025.', source: widgets.proof[1].id },
      { text: 'We did 8 gadget polishing jobs.', source: gadgets.proof[1].id },
    ]);
    expect(t.claimsOn(result.approvalId).map((claim) => claim.status)).toEqual(['sourced', 'sourced']);
  });

  it('leaves a clean work tree when the claim check breaks', async () => {
    t = setup({ aboutHtml: PROOF_HTML });
    await t.call('seo.newpage_proof', TOPIC);
    t.writePage();
    const spy = jest.spyOn(claimsModule, 'reviewPageClaims').mockImplementation(() => {
      throw new Error('broken check');
    });
    try {
      expect(await t.propose()).toMatchObject({ ok: false, detail: 'broken check' });
    } finally {
      spy.mockRestore();
    }
    expect(t.git('status', '--porcelain')).toBe('');
  });

  it('finds the site in a subfolder of a repository', async () => {
    t = setup({ aboutHtml: PROOF_HTML });
    mkdirSync(join(t.root, 'site'));
    t.write('site/about.html', `<p>We did 5 widget sizing trips.</p>`);
    t.git('add', '.');
    t.git('commit', '-m', 'subfolder');
    t.store.put('workspaces', { id: 'ws', realPath: join(t.root, 'site') });
    const check = await t.call('seo.newpage_proof', TOPIC);
    expect(check.proof.map((p: { text: string }) => p.text)).toEqual(['We did 5 widget sizing trips.']);
  });

  it('lets a question that expired be asked again', async () => {
    t = setup();
    await t.call('seo.newpage_proof', TOPIC);
    await t.call('seo.newpage_ask_owner', TOPIC);
    const [row] = t.approvals.listPending();
    t.store.put('approvals', { ...t.store.get('approvals', row!.id)!, expiresAt: '2020-01-01T00:00:00.000Z' });
    expect(t.eligible()).toBe(true);
    expect(await t.call('seo.newpage_ask_owner', TOPIC)).toMatchObject({ status: 'asked' });
  });

  it('remembers a topic when its cluster of queries changes', async () => {
    t = setup();
    const grown = { queries: ['widget sizing', 'widget fitting', 'widget width'] };
    await t.call('seo.newpage_proof', TOPIC);
    await t.call('seo.newpage_ask_owner', TOPIC);
    await t.approvals.approve(t.approvals.listPending()[0]!.id, { answers: ['We sized 12 widgets in May.', 'It costs $90.'] });
    await t.approvals.executeApprovedForInstance(INSTANCE);
    expect(await t.call('seo.newpage_proof', grown)).toMatchObject({ next: 'write', found: 2 });
  });

  it('gives a long answer in full, so it can be quoted', async () => {
    t = setup();
    const long = `${'We measured every single widget by hand. '.repeat(60)}It cost $1,234 and took 9 days.`;
    await t.call('seo.newpage_proof', TOPIC);
    await t.call('seo.newpage_ask_owner', TOPIC);
    await t.approvals.approve(t.approvals.listPending()[0]!.id, { answers: [long] });
    await t.approvals.executeApprovedForInstance(INSTANCE);
    const [item] = (await t.call('seo.newpage_proof', TOPIC)).proof;
    expect(item.text.endsWith('…')).toBe(true);
    let text = '';
    let offset: number | undefined = 0;
    while (offset !== undefined) {
      const part = await t.call('seo.newpage_proof', { ...TOPIC, id: item.id, offset });
      text += part.text;
      offset = part.nextOffset;
    }
    expect(text).toBe(long);
    expect(await t.call('seo.newpage_proof', { ...TOPIC, id: 'p0' })).toHaveProperty('error');
  });

  it('does not nag: a declined topic stays closed and answered questions are not repeated', async () => {
    t = setup();
    expect(await t.call('seo.newpage_ask_owner', TOPIC)).toHaveProperty('error');
    await t.call('seo.newpage_proof', TOPIC);
    await t.call('seo.newpage_ask_owner', TOPIC);
    const first = t.approvals.listPending()[0]!;
    await t.approvals.approve(first.id, { answers: ['Only one job so far.'] });
    await t.approvals.executeApprovedForInstance(INSTANCE);
    expect(await t.call('seo.newpage_proof', TOPIC)).toMatchObject({ next: 'ask_owner', found: 1 });
    expect(await t.call('seo.newpage_ask_owner', TOPIC)).toMatchObject({ status: 'already_asked' });
    expect(
      await t.call('seo.newpage_ask_owner', { ...TOPIC, questions: ['Which widget sizes do you stock?'] }),
    ).toMatchObject({ status: 'asked' });
    await t.approvals.reject(t.approvals.listPending()[0]!.id, 'nothing to add');
    expect(await t.call('seo.newpage_ask_owner', TOPIC)).toMatchObject({ status: 'declined' });
    const grown = { queries: ['widget sizing', 'widget fitting', 'widget width'] };
    await t.call('seo.newpage_proof', grown);
    expect(await t.call('seo.newpage_ask_owner', grown)).toMatchObject({ status: 'declined' });
    expect(t.approvals.listPending()).toHaveLength(0);
  });

  it('fails an approval sent without any answer', async () => {
    t = setup();
    await t.call('seo.newpage_proof', TOPIC);
    await t.call('seo.newpage_ask_owner', TOPIC);
    await t.approvals.approve(t.approvals.listPending()[0]!.id, { answers: ['', '  '] });
    const [row] = await t.approvals.executeApprovedForInstance(INSTANCE);
    expect(row).toMatchObject({ status: 'failed' });
    expect(t.store.count('seo_newpage_answers')).toBe(0);
  });

  it('lists proof in pages that fit a tool result, with stable ids', async () => {
    const facts = Array.from({ length: 30 }, (_, i) => `<p>Widget sizing visit ${i} took us ${'very '.repeat(30)}long.</p>`).join('');
    t = setup({ aboutHtml: facts });
    const seen: string[] = [];
    let offset: number | undefined = 0;
    while (offset !== undefined) {
      const page = await t.call('seo.newpage_proof', { ...TOPIC, offset });
      seen.push(...page.proof.map((p: { id: string }) => p.id));
      offset = page.nextOffset;
    }
    expect(new Set(seen).size).toBe(30);
    expect(seen).toHaveLength(30);
  });
});

describe('write_new_page instructions', () => {
  const task = seoPack.seedTasks!.find((row) => row.slug === TASK)!;
  it('forbid invented proof, ask for answer-first sections and offer the tools', () => {
    expect(task.instructions).toMatch(
      /Never invent testimonials, reviews, projects, statistics, qualifications or locations/,
    );
    expect(task.instructions).toMatch(/main section answer one question/);
    expect(task.instructions).toMatch(/recommend improving that page/);
    expect(task.instructions.length).toBeLessThan(8000);
    expect(task.allowedTools).toEqual(
      expect.arrayContaining(['seo.newpage_proof', 'seo.newpage_ask_owner', 'git.propose']),
    );
    // Above the version on earlier installs, or they would keep the old text.
    expect(task.seedVersion).toBe(4);
  });
});
