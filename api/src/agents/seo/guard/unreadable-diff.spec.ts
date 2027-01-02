jest.setTimeout(120_000);

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createBareOriginFixture, type GitRepoFixture } from '../../../../test/fixtures/git/repo-harness';
import { createGitServiceForTests } from '../../../../test/git-service-factory';
import { testPack } from '../../../../test/packs/test-pack';
import { AgentsService } from '../../../core/agents/agents.service';
import { defaultGitExec } from '../../../core/git/git-exec';
import type { GitService } from '../../../core/git/git.service';
import type { ProposeOutcome } from '../../../core/git/git.types';
import { EventsService } from '../../../core/store/events.service';
import { SqliteStore } from '../../../core/store/sqlite-store';
import { StoreService } from '../../../core/store/store.service';
import { SEO_GUARD_RULE_IDS, seoGuardRules } from './index';

const UNREADABLE = 'platform.readable-diff';
const NOINDEX_RULE = `seo.${SEO_GUARD_RULE_IDS.noindex}`;
const CONTENT_RULES: string[] = [
  SEO_GUARD_RULE_IDS.noindex,
  SEO_GUARD_RULE_IDS.robots,
  SEO_GUARD_RULE_IDS.canonical,
];

const PAGE = '<html>\n<head>\n<title>Roofs</title>\n</head>\n<body>\n<p>We repair roofs.</p>\n</body>\n</html>\n';
const NOINDEX_PAGE = PAGE.replace('</head>', '<meta name="robots" content="noindex">\n</head>');
const ORDINARY_PAGE = PAGE.replace('We repair roofs.', 'We repair and clean roofs.');
/** More than the 10 MB of output that git may print. */
const HUGE_TEXT = '<p>filler text</p>\n'.repeat(600_000);
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');

const utf16 = (text: string) => Buffer.from(`\ufeff${text}`, 'utf16le');

describe('a change whose diff git changes, hides or cuts off', () => {
  let fx: GitRepoFixture;
  let dir: string;
  let service: GitService;

  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: fx.cloneDir, encoding: 'utf8', stdio: 'pipe' });
  const write = (path: string, content: string | Buffer) => writeFileSync(join(fx.cloneDir, path), content);
  const commit = (path: string, content: string | Buffer) => {
    write(path, content);
    git('add', '.');
    git('commit', '-m', path);
    git('push');
  };
  const input = () => ({
    workspacePath: fx.cloneDir,
    originUrl: fx.originUrl,
    publishBranch: 'main',
    buildCommand: '',
    kindId: 'seo',
    taskId: 'seo.t',
    instanceId: 'ins-1',
    workspaceId: 'ws-1',
    summary: 'page',
    changeKind: 'page',
    targets: [],
  });
  const propose = () => service.propose(input());
  const ruleOf = (result: ProposeOutcome) => (result.ok ? 'allowed' : result.refusal?.ruleId);
  const messageOf = (result: ProposeOutcome) => (result.ok ? '' : result.refusal?.message);

  beforeEach(() => {
    fx = createBareOriginFixture();
    commit('page.html', PAGE);
    dir = mkdtempSync(join(tmpdir(), 'unreadable-diff-'));
    const sqlite = new SqliteStore(join(dir, 'store.sqlite'));
    const store = new StoreService();
    store.attachForTests(sqlite);
    const events = new EventsService();
    events.attachForTests(sqlite);
    const agents = new AgentsService(store);
    agents.registerPackForTests({
      ...testPack,
      manifest: { ...testPack.manifest, id: 'seo' },
      guardRules: seoGuardRules.filter(({ id }) => CONTENT_RULES.includes(id)),
    });
    service = createGitServiceForTests(agents, events, store);
  });
  afterEach(() => {
    fx.dispose();
    rmSync(dir, { recursive: true, force: true });
  });

  it('allows an ordinary change', async () => {
    write('page.html', ORDINARY_PAGE);
    expect(ruleOf(await propose())).toBe('allowed');
  });

  it('refuses a changed page over the limit, says why and restores it', async () => {
    write('page.html', NOINDEX_PAGE + HUGE_TEXT);
    const result = await propose();
    expect(ruleOf(result)).toBe(UNREADABLE);
    expect(messageOf(result)).toBe('Cannot read the diff: the output is larger than 10 MB');
    expect(readFileSync(join(fx.cloneDir, 'page.html'), 'utf8')).toBe(PAGE);
  });

  it('refuses a new page over the limit and removes it', async () => {
    write('new.html', HUGE_TEXT + NOINDEX_PAGE);
    expect(ruleOf(await propose())).toBe(UNREADABLE);
    expect(existsSync(join(fx.cloneDir, 'new.html'))).toBe(false);
  });

  it('refuses an approved draft over the limit and takes it off the branch', async () => {
    const before = git('rev-parse', 'HEAD');
    git('checkout', '-b', 'agent/draft-1');
    write('page.html', NOINDEX_PAGE + HUGE_TEXT);
    git('commit', '-am', 'draft');
    const result = await service.applyApprovedRepoDraft({ ...input(), draftBranch: 'agent/draft-1' });
    expect(ruleOf(result)).toBe(UNREADABLE);
    expect(git('rev-parse', 'main')).toBe(before);
  });

  it.each([
    ['color.ui', 'always'],
    ['diff.context', '0'],
    ['diff.external', 'true'],
  ])('sees an added noindex with %s=%s', async (key, value) => {
    git('config', key, value);
    write('page.html', NOINDEX_PAGE);
    expect(ruleOf(await propose())).toBe(NOINDEX_RULE);
  });

  it.each([
    ['color.ui', 'always'],
    ['diff.context', '0'],
  ])('allows an ordinary change with %s=%s', async (key, value) => {
    git('config', key, value);
    write('page.html', ORDINARY_PAGE);
    expect(ruleOf(await propose())).toBe('allowed');
  });

  it('knows robots.txt with diff.noprefix=true', async () => {
    commit('robots.txt', 'User-agent: *\n');
    git('config', 'diff.noprefix', 'true');
    write('robots.txt', 'User-agent: *\nDisallow: /\n');
    expect(ruleOf(await propose())).toBe(`seo.${SEO_GUARD_RULE_IDS.robots}`);
  });

  it('refuses a page marked -diff and names it', async () => {
    commit('.gitattributes', '*.html -diff\n');
    mkdirSync(join(fx.cloneDir, 'web/blog'), { recursive: true });
    commit('web/blog/roof repair.html', PAGE);
    write('web/blog/roof repair.html', NOINDEX_PAGE);
    const result = await propose();
    expect(ruleOf(result)).toBe(UNREADABLE);
    expect(messageOf(result)).toContain('Cannot check web/blog/roof repair.html:');
  });

  it('refuses a page that became UTF-16', async () => {
    write('page.html', utf16(NOINDEX_PAGE));
    expect(ruleOf(await propose())).toBe(UNREADABLE);
  });

  it('refuses a new UTF-16 page', async () => {
    write('new page.html', utf16(NOINDEX_PAGE));
    expect(ruleOf(await propose())).toBe(UNREADABLE);
  });

  it('refuses a UTF-16 page that the attribute diff shows as text', async () => {
    commit('.gitattributes', '*.html diff\n');
    write('page.html', utf16(NOINDEX_PAGE));
    expect(ruleOf(await propose())).toBe(UNREADABLE);
  });

  it('allows a new and a changed image', async () => {
    commit('old.png', PNG);
    write('old.png', Buffer.concat([PNG, PNG]));
    write('new photo.png', PNG);
    expect(ruleOf(await propose())).toBe('allowed');
  });

  it('sees an added noindex next to an image', async () => {
    write('photo.png', PNG);
    write('page.html', NOINDEX_PAGE);
    expect(ruleOf(await propose())).toBe(NOINDEX_RULE);
  });

  it('refuses a new folder that is a repository of its own', async () => {
    mkdirSync(join(fx.cloneDir, 'nested'));
    execFileSync('git', ['init'], { cwd: join(fx.cloneDir, 'nested'), stdio: 'pipe' });
    write('nested/page.html', NOINDEX_PAGE);
    expect(ruleOf(await propose())).toBe(UNREADABLE);
  });

  it('refuses when git cannot list the changed files', async () => {
    service.attachGitForTests((cwd, args) =>
      args.includes('status') ? Promise.reject(new Error('index is locked')) : defaultGitExec(cwd, args),
    );
    write('page.html', ORDINARY_PAGE);
    const result = await propose();
    expect(ruleOf(result)).toBe(UNREADABLE);
    expect(messageOf(result)).toContain('index is locked');
  });
});
