jest.setTimeout(120_000);

import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createBareOriginFixture } from '../../../../test/fixtures/git/repo-harness';
import { createMailServiceStub } from '../../../../test/fixtures/mail-services-stub';
import { createGitServiceForTests } from '../../../../test/git-service-factory';
import { AgentsService } from '../../../core/agents/agents.service';
import { APPROVALS_COLLECTION } from '../../../core/approvals/approval.types';
import { ApprovalsService } from '../../../core/approvals/approvals.service';
import type { MailService } from '../../../core/mail/mail.service';
import { EventsService } from '../../../core/store/events.service';
import { SqliteStore } from '../../../core/store/sqlite-store';
import { StoreService } from '../../../core/store/store.service';
import { createGitTools } from '../../../core/tools/git-tools';
import { PassContextStore } from '../../../core/tools/pass-context.store';
import { buildToolContext } from '../../../core/tools/tool-context';
import seoPack from '../index';
import { SEO_NEWPAGE_PROOF_COLLECTION } from './proof';

const INSTANCE = 'inst-seo';
const WORDS = Array.from({ length: 320 }, (_, i) => `unique${i}`).join(' ');

/** A site in a real repository, where only the listed files may change. */
function setup(site: Record<string, string>, newPage: { path: string; file: string }) {
  const fx = createBareOriginFixture();
  const root = fx.cloneDir;
  const write = (files: Record<string, string>) => {
    for (const [file, content] of Object.entries(files)) {
      mkdirSync(dirname(join(root, file)), { recursive: true });
      writeFileSync(join(root, file), content);
    }
  };
  write({ ...site, 'sitemap.xml': '<urlset></urlset>' });
  for (const args of [['add', '.'], ['commit', '-m', 'site'], ['push']]) {
    execFileSync('git', args, { cwd: root, stdio: 'pipe' });
  }
  const dir = mkdtempSync(join(tmpdir(), 'new-files-'));
  const sqlite = new SqliteStore(join(dir, 'store.sqlite'));
  const store = new StoreService();
  store.attachForTests(sqlite);
  const events = new EventsService();
  events.attachForTests(sqlite);
  const agents = new AgentsService(store);
  agents.registerPackForTests(seoPack);
  const git = createGitServiceForTests(agents, events, store);
  const approvals = new ApprovalsService(
    store, events, agents, createMailServiceStub() as unknown as MailService, git,
  );
  const passContext = new PassContextStore();
  const files = [...Object.keys(site), newPage.file];
  store.put('instances', {
    id: INSTANCE, workspaceId: 'ws', kindId: 'seo', settings: {}, budgetCounters: {},
    state: { status: 'running', taskId: 'seo.write_new_page' },
    profile: {
      seoDiscovery: {
        value: {
          pages: [
            ...Object.keys(site).map((file) => ({ path: `/${file.replace(/\.\w+$/, '')}`, sourceFiles: [file] })),
            { path: newPage.path, sourceFiles: [newPage.file] },
          ],
          sources: { titles: files, meta: files, canonical: [], jsonld: [], links: files, sitemap: ['sitemap.xml'] },
        },
      },
    },
  });
  // These tests are about files, so the pass has already found proof for the topic.
  store.put(SEO_NEWPAGE_PROOF_COLLECTION, {
    id: 'run-1:roof', runId: 'run-1', instanceId: INSTANCE, topicKey: 'roof',
    queries: ['roof repair'], items: [], enough: true,
  });
  void passContext.beginChoice(INSTANCE, 'run-1', []);
  passContext.markTaskPhase(INSTANCE);
  Object.assign(passContext.get(INSTANCE)!, {
    workspacePath: root, publishBranch: 'main', buildCommand: 'true', originUrl: fx.originUrl,
    taskId: 'seo.write_new_page',
  });
  const tool = createGitTools({ git, passContext, approvals }).find((row) => row.name === 'git.propose')!;
  const url = `https://www.example.com${newPage.path}`;
  return {
    url,
    /** Writes the files and the sitemap entry, and proposes them. */
    propose: async (changes: Record<string, string>) => {
      write({ ...changes, 'sitemap.xml': `<urlset><loc>${url}</loc></urlset>` });
      const ctx = buildToolContext({
        store, events,
        instance: store.get('instances', INSTANCE) as never,
        run: { id: 'run-1', workspaceId: 'ws', instanceId: INSTANCE, taskId: 'seo.write_new_page', toolCalls: [], createdAt: '', updatedAt: '' },
      });
      return (await tool.handler(ctx, { summary: 'Add a page', kind: 'newPage', targets: [url] })) as {
        status?: string; approvalId?: string; refusal?: { ruleId: string };
      };
    },
    draftOf: (approvalId: string) =>
      store.get(APPROVALS_COLLECTION, approvalId) as unknown as { draft: { unifiedDiff: string } },
    dispose: () => {
      fx.dispose();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

let t: ReturnType<typeof setup>;
afterEach(() => t.dispose());

describe('a new page in a new folder', () => {
  const html = (title: string, body: string) =>
    `<html><head><title>${title}</title><meta name="description" content="${title}"></head><body><h1>${title}</h1><p>${body}</p></body></html>`;
  const site = { 'about.html': html('About', 'Who we are'), 'guide.html': html('Guide', 'How we work') };
  const link = '<a href="/services/roof-repair">Roof repair</a>';
  const change = (file: string) => ({
    [file]: html('Roof repair', WORDS),
    'about.html': html('About', `Who we are ${link}`),
    'guide.html': html('Guide', `How we work ${link}`),
  });

  it.each(['services/roof-repair.html', 'services/roofs/repair.html', 'nos services/toîture.html'])(
    'reaches the approval when %s is an allowed source',
    async (file) => {
      t = setup(site, { path: '/services/roof-repair', file });
      const result = await t.propose(change(file));
      expect(result).toMatchObject({ status: 'pending_approval' });
      expect(t.draftOf(result.approvalId!).draft.unifiedDiff).toContain('unique319');
    },
  );

  it.each([
    ['another file in the new folder', 'services/notes.html'],
    ['a file in another new folder', 'other/page.html'],
    ['a file in a folder below it', 'services/extra/page.html'],
  ])('is refused together with %s', async (_, extra) => {
    const file = 'services/roof-repair.html';
    t = setup(site, { path: '/services/roof-repair', file });
    const result = await t.propose({ ...change(file), [extra]: html('Extra', 'Extra') });
    expect(result.refusal?.ruleId).toBe('seo.outside-sources');
  });
});

describe('a new Markdown page', () => {
  const FILE = 'services/roof-repair.md';
  const markdown = (title: string, body: string, options: { heading?: string; description?: string } = {}) =>
    `---\ntitle: ${title}\ndescription: ${options.description ?? `About ${title}`}\n---\n${options.heading ?? `# ${title}`}\n\n${body}\n`;
  const site = { 'about.md': markdown('About', 'Who we are.'), 'guide.md': markdown('Guide', 'How we work.') };
  const link = '[Roof repair](/services/roof-repair "Roofs")';
  const links = {
    'about.md': markdown('About', `Who we are. ${link}`),
    'guide.md': markdown('Guide', `How we work. ${link}`),
  };
  const proposePage = (page: string, changes: Record<string, string> = links) => {
    t = setup(site, { path: '/services/roof-repair', file: FILE });
    return t.propose({ [FILE]: page, ...changes });
  };

  it('reaches the approval when it is complete', async () => {
    expect(await proposePage(markdown('Roof repair', WORDS))).toMatchObject({ status: 'pending_approval' });
  });

  it.each([
    ['a title', markdown('', WORDS, { heading: '# Roof repair' })],
    ['a description', markdown('Roof repair', WORDS, { description: '' })],
    ['a heading', markdown('Roof repair', WORDS, { heading: '' })],
    ['front matter', `# Roof repair\n\n${WORDS}\n`],
    ['enough words', markdown('Roof repair', 'Too short.')],
    ['a title of its own', markdown('About', WORDS, { heading: '# Roof repair' })],
  ])('is refused without %s', async (_, page) => {
    expect((await proposePage(page)).refusal?.ruleId).toBe('seo.newpage-quality-gate');
  });

  it('may leave the heading to the layout when the other pages do', async () => {
    const bare = (title: string, body: string) => markdown(title, body, { heading: '' });
    t = setup(
      { 'about.md': bare('About', 'Who we are.'), 'guide.md': bare('Guide', 'How we work.') },
      { path: '/services/roof-repair', file: FILE },
    );
    const result = await t.propose({
      [FILE]: bare('Roof repair', WORDS),
      'about.md': bare('About', `Who we are. ${link}`),
      'guide.md': bare('Guide', 'How we work. [Roofs](services/roof-repair.md)'),
    });
    expect(result).toMatchObject({ status: 'pending_approval' });
  });

  it('is refused when only one page links to it', async () => {
    const result = await proposePage(markdown('Roof repair', WORDS), { 'about.md': links['about.md'] });
    expect(result.refusal?.ruleId).toBe('seo.newpage-quality-gate');
  });

  it('is refused when it copies a paragraph of another Markdown page', async () => {
    const copied = 'We have repaired roofs in this town for longer than anyone can remember.';
    t = setup({ ...site, 'story.md': markdown('Story', copied) }, { path: '/services/roof-repair', file: FILE });
    const result = await t.propose({ [FILE]: markdown('Roof repair', `${WORDS}\n\n${copied}`), ...links });
    expect(result.refusal?.ruleId).toBe('seo.newpage-quality-gate');
  });
});
