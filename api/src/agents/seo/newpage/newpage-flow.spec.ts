jest.setTimeout(120_000);

import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AgentsService } from '../../../core/agents/agents.service';
import { ApprovalsService } from '../../../core/approvals/approvals.service';
import { APPROVALS_COLLECTION } from '../../../core/approvals/approval.types';
import { EventsService } from '../../../core/store/events.service';
import { SqliteStore } from '../../../core/store/sqlite-store';
import { StoreService } from '../../../core/store/store.service';
import { evaluateTaskEligibility } from '../../../core/loop/eligibility';
import { createGitTools } from '../../../core/tools/git-tools';
import { PassContextStore } from '../../../core/tools/pass-context.store';
import { buildToolContext } from '../../../core/tools/tool-context';
import { createMailServiceStub } from '../../../../test/fixtures/mail-services-stub';
import { MailService } from '../../../core/mail/mail.service';
import { createBareOriginFixture } from '../../../../test/fixtures/git/repo-harness';
import { createGitServiceForTests } from '../../../../test/git-service-factory';
import seoPack from '../index';
import { SEO_NEWPAGE_PROOF_COLLECTION } from './proof';

function writeCompliantNewPage(root: string): void {
  const body = Array.from({ length: 320 }, (_, i) => `unique${i}`).join(' ');
  writeFileSync(
    join(root, 'public', 'sitemap.xml'),
    `<?xml version="1.0"?><urlset><loc>https://www.example.com/</loc><loc>https://www.example.com/new/gap-page</loc></urlset>`,
  );
  writeFileSync(
    join(root, 'pages', 'gap-page.html'),
    `<!doctype html><html><head><title>Widget sizing handbook</title><meta name="description" content="Unique widget sizing handbook."></head><body><h1>Widget sizing handbook</h1><p>${body}</p></body></html>`,
  );
  writeFileSync(
    join(root, 'about.html'),
    `<html><body><a href="/new/gap-page">Widget sizing</a></body></html>`,
  );
  // The gate counts linking pages, not links: two links from one page are one.
  writeFileSync(
    join(root, 'guide.html'),
    `<html><body><a href="/new/gap-page">Size guide</a></body></html>`,
  );
}

describe('newpage flow (AC-3)', () => {
  it('queues pending approval and blocks a second write_new_page in the same week', async () => {
    const fx = createBareOriginFixture();
    const dir = mkdtempSync(join(tmpdir(), 'newpage-flow-'));
    const sqlite = new SqliteStore(join(dir, 'store.sqlite'));
    const store = new StoreService();
    store.attachForTests(sqlite);
    const events = new EventsService();
    events.attachForTests(sqlite);
    const agents = new AgentsService(store);
    agents.registerPackForTests(seoPack);
    const git = createGitServiceForTests(agents, events, store);
    const mail = createMailServiceStub() as unknown as MailService;
    const approvals = new ApprovalsService(store, events, agents, mail, git);
    const passContext = new PassContextStore();

    const profile = {
      domain: { value: 'https://www.example.com', evidence: [] },
      framework: 'static',
      rendering: 'static',
      buildCommand: 'true',
      pages: [
        { path: '/about', sourceFiles: ['about.html'] },
        { path: '/guide', sourceFiles: ['guide.html'] },
        { path: '/new/gap-page', sourceFiles: ['pages/gap-page.html'] },
      ],
      sources: {
        titles: ['about.html', 'guide.html', 'pages/gap-page.html'],
        meta: ['pages/gap-page.html'],
        canonical: [],
        jsonld: [],
        links: ['about.html', 'guide.html'],
        sitemap: ['public/sitemap.xml'],
      },
    };

    store.put('instances', {
      id: 'inst-seo',
      workspaceId: 'ws',
      kindId: 'seo',
      settings: {},
      state: { status: 'running', taskId: 'seo.write_new_page' },
      profile: { seoDiscovery: { value: profile } },
      budgetCounters: {},
    });

    mkdirSync(join(fx.cloneDir, 'pages'), { recursive: true });
    mkdirSync(join(fx.cloneDir, 'public'), { recursive: true });
    // The linking pages exist already, so only the gap page is new.
    for (const file of ['about.html', 'guide.html']) {
      writeFileSync(join(fx.cloneDir, file), '<html><body></body></html>');
    }
    for (const args of [['add', '.'], ['commit', '-m', 'site'], ['push']]) {
      execFileSync('git', args, { cwd: fx.cloneDir, stdio: 'pipe' });
    }
    writeCompliantNewPage(fx.cloneDir);

    const tool = createGitTools({ git, passContext, approvals }).find(
      (row) => row.name === 'git.propose',
    )!;

    const ctx = buildToolContext({
      store,
      events,
      instance: store.get('instances', 'inst-seo') as never,
      run: {
        id: 'run-newpage',
        workspaceId: 'ws',
        instanceId: 'inst-seo',
        taskId: 'seo.write_new_page',
        toolCalls: [],
        createdAt: '',
        updatedAt: '',
      },
    });
    passContext.beginChoice('inst-seo', 'run-newpage', []);
    passContext.markTaskPhase('inst-seo');
    const pass = passContext.get('inst-seo')!;
    pass.workspacePath = fx.cloneDir;
    pass.publishBranch = 'main';
    pass.buildCommand = 'true';
    pass.originUrl = fx.originUrl;
    pass.taskId = 'seo.write_new_page';

    // What seo.newpage_proof stores when it finds enough. proof-flow.spec.ts tests the tool itself.
    store.put(SEO_NEWPAGE_PROOF_COLLECTION, {
      id: 'run-newpage:sizing widget',
      runId: 'run-newpage',
      instanceId: 'inst-seo',
      topicKey: 'sizing widget',
      queries: ['widget sizing'],
      items: [],
      enough: true,
    });

    const pending = await tool.handler(ctx, {
      summary: 'Add widget sizing gap page',
      kind: 'newPage',
      targets: ['https://www.example.com/new/gap-page'],
    });
    expect(pending).toMatchObject({ status: 'pending_approval' });

    const approvalId = String((pending as { approvalId: string }).approvalId);
    expect(store.get(APPROVALS_COLLECTION, approvalId)?.status).toBe('pending');

    const task = {
      id: 'seo.write_new_page',
      kind: 'seo',
      name: 'Write a new page',
      instructions: 'x',
      enabled: true,
      version: 2,
      seedVersion: 2,
      editedByYou: false,
      limits: {
        budgetKey: 'seo.newPage',
        actionType: 'seo.newPage',
      },
      allowedTools: ['seo.newpage_intent_check', 'git.propose'],
    };

    const eligibility = evaluateTaskEligibility(task, {
      store,
      instanceId: 'inst-seo',
      workspaceId: 'ws',
      knownTools: new Set(task.allowedTools),
      budgetLimit: () => ({ period: 'week', limit: 1 }),
      budgetLeft: () => 1,
      isTargetLocked: () => false,
      packRules: seoPack.eligibilityRules!.map((rule) => ({
        ...rule,
        check: rule.check,
      })),
    });
    expect(eligibility.eligible).toBe(false);
    expect(eligibility.reason).toBe('pack_rule');

    fx.dispose();
    rmSync(dir, { recursive: true, force: true });
  });
});