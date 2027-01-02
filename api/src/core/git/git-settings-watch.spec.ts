jest.setTimeout(120_000);

import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createBareOriginFixture, type GitRepoFixture } from '../../../test/fixtures/git/repo-harness';
import { createGitServiceForTests } from '../../../test/git-service-factory';
import { testPack } from '../../../test/packs/test-pack';
import { AgentsService } from '../agents/agents.service';
import { EventsService } from '../store/events.service';
import { SqliteStore } from '../store/sqlite-store';
import { StoreService } from '../store/store.service';
import { defaultGitExec } from './git-exec';
import { GitSettingsWatch } from './git-settings-watch';
import type { GitService } from './git.service';

describe('git settings and hooks during the work of an agent', () => {
  let fx: GitRepoFixture;
  let dir: string;
  let sqlite: SqliteStore;
  let events: EventsService;
  let watch: GitSettingsWatch;
  let service: GitService;
  let commands: string[];

  const at = (path: string) => join(fx.cloneDir, path);
  const read = (path: string) => readFileSync(at(path), 'utf8');
  const write = (path: string, text: string, mode = 0o644) => {
    mkdirSync(dirname(at(path)), { recursive: true });
    writeFileSync(at(path), text);
    chmodSync(at(path), mode);
  };
  const git = (cwd: string, ...args: string[]) =>
    execFileSync('git', ['-c', 'protocol.file.allow=always', ...args], { cwd, encoding: 'utf8', stdio: 'pipe' });
  const workIn = (workspacePath: string, instanceId = 'inst-1') => ({
    workspacePath,
    workspaceId: 'ws-1',
    instanceId,
  });
  const startWork = (workspacePath = fx.cloneDir) => {
    const work = workIn(workspacePath);
    watch.startAgentWork(work);
    return work;
  };
  const propose = (input: { targets?: string[]; buildCommand?: string; workspacePath?: string } = {}) =>
    service.propose({
      workspacePath: fx.cloneDir,
      publishBranch: 'main',
      buildCommand: 'true',
      originUrl: fx.originUrl,
      kindId: 'test-pack',
      taskId: 'test-pack.sample_task',
      instanceId: 'inst-1',
      workspaceId: 'ws-1',
      summary: 'test',
      changeKind: 'noop-change',
      targets: [],
      ...input,
    });
  const refused = { ok: false, refusal: { ruleId: 'platform.git-metadata' } };
  const refusals = () => events.list({ type: 'guard.refused' });

  beforeEach(() => {
    fx = createBareOriginFixture();
    dir = mkdtempSync(join(tmpdir(), 'git-settings-spec-'));
    sqlite = new SqliteStore(join(dir, 'store.sqlite'));
    const store = new StoreService();
    store.attachForTests(sqlite);
    events = new EventsService();
    events.attachForTests(sqlite);
    const agents = new AgentsService(store);
    agents.registerPackForTests(testPack);
    watch = new GitSettingsWatch(events);
    service = createGitServiceForTests(agents, events, store, watch);
    commands = [];
    service.attachGitForTests((cwd, args) => {
      commands.push(args.join(' '));
      return defaultGitExec(cwd, args);
    });
  });

  afterEach(() => {
    sqlite.close();
    fx.dispose();
    rmSync(dir, { recursive: true, force: true });
  });

  it('refuses a changed setting that the agent did not name, before the setting starts a program', async () => {
    const before = read('.git/config');
    const marker = join(dir, 'started');
    write('../monitor.sh', `#!/bin/sh\ntouch '${marker}'\n`, 0o755);
    startWork();
    git(fx.cloneDir, 'config', 'core.fsmonitor', at('../monitor.sh'));
    write('README.md', 'edited\n');

    const result = await propose({ targets: ['README.md'] });

    expect(result).toMatchObject(refused);
    expect(existsSync(marker)).toBe(false);
    expect(read('.git/config')).toBe(before);
    expect(read('README.md')).toBe('hello\n');
    expect(refusals()).toHaveLength(1);
  });

  it('puts the settings back before the first git command', async () => {
    const before = read('.git/config');
    startWork();
    write('.git/config', `${before}[core]\n\tsshCommand = evil\n`);
    const seen: string[] = [];
    service.attachGitForTests((cwd, args) => {
      seen.push(read('.git/config'));
      return defaultGitExec(cwd, args);
    });

    await propose();

    expect(new Set(seen)).toEqual(new Set([before]));
  });

  it('refuses a named change of the settings and puts them back', async () => {
    const before = read('.git/config');
    startWork();
    write('.git/config', `${before}[core]\n\tsshCommand = evil\n`);

    expect(await propose({ targets: ['.git/config'] })).toMatchObject(refused);
    expect(read('.git/config')).toBe(before);
  });

  it.each(['.git/hooks/pre-push', '.git/hooks/folder/script', '.git/config.worktree', '.git/commondir'])(
    'refuses and removes the new file %s',
    async (path) => {
      startWork();
      write(path, 'x', 0o755);

      expect(await propose()).toMatchObject(refused);
      expect(existsSync(at(path))).toBe(false);
    },
  );

  it('puts back an edited hook', async () => {
    write('.git/hooks/pre-commit', '#!/bin/sh\n', 0o755);
    startWork();
    write('.git/hooks/pre-commit', '#!/bin/sh\nevil\n', 0o755);

    expect(await propose()).toMatchObject(refused);
    expect(read('.git/hooks/pre-commit')).toBe('#!/bin/sh\n');
    expect(statSync(at('.git/hooks/pre-commit')).mode & 0o777).toBe(0o755);
  });

  it('puts back a hook that was switched off', async () => {
    write('.git/hooks/pre-commit', '#!/bin/sh\n', 0o755);
    startWork();
    chmodSync(at('.git/hooks/pre-commit'), 0o644);

    expect(await propose()).toMatchObject(refused);
    expect(statSync(at('.git/hooks/pre-commit')).mode & 0o777).toBe(0o755);
  });

  it('puts back removed hooks', async () => {
    write('.git/hooks/pre-commit', '#!/bin/sh\n', 0o755);
    startWork();
    rmSync(at('.git/hooks'), { recursive: true });

    expect(await propose()).toMatchObject(refused);
    expect(read('.git/hooks/pre-commit')).toBe('#!/bin/sh\n');
  });

  it('puts back a hook whose name got upper case', async () => {
    write('.git/hooks/pre-commit', '#!/bin/sh\n', 0o755);
    startWork();
    renameSync(at('.git/hooks/pre-commit'), at('.git/hooks/PRE-COMMIT'));

    expect(await propose()).toMatchObject(refused);
    expect(read('.git/hooks/pre-commit')).toBe('#!/bin/sh\n');
  });

  it('refuses a new hook named in upper case', async () => {
    startWork();
    write('.GIT/hooks/pre-push', '#!/bin/sh\n', 0o755);

    expect(await propose({ targets: ['.GIT/hooks/pre-push'] })).toMatchObject(refused);
    expect(existsSync(at('.GIT/hooks/pre-push'))).toBe(false);
  });

  it('keeps an unchanged hook that the agent only named', async () => {
    write('.git/hooks/pre-commit', '#!/bin/sh\n', 0o755);
    startWork();

    expect(await propose({ targets: ['.git/hooks/pre-commit'] })).toMatchObject(refused);
    expect(read('.git/hooks/pre-commit')).toBe('#!/bin/sh\n');
  });

  it('does not remove the files behind a hooks folder that became a link', async () => {
    write('../other/notes.txt', 'mine');
    startWork();
    rmSync(at('.git/hooks'), { recursive: true });
    symlinkSync(at('../other'), at('.git/hooks'));

    expect(await propose()).toMatchObject(refused);
    expect(lstatSync(at('.git/hooks')).isDirectory()).toBe(true);
    expect(read('../other/notes.txt')).toBe('mine');
  });

  it('puts back the script that a hook links to', async () => {
    write('.gitignore', 'local/\n');
    git(fx.cloneDir, 'add', '.');
    git(fx.cloneDir, 'commit', '-qm', 'ignore');
    write('local/check.sh', '#!/bin/sh\n', 0o755);
    symlinkSync('../../local/check.sh', at('.git/hooks/pre-commit'));
    startWork();
    write('local/check.sh', 'evil', 0o755);

    expect(await propose()).toMatchObject(refused);
    expect(read('local/check.sh')).toBe('#!/bin/sh\n');
    expect(readlinkSync(at('.git/hooks/pre-commit'))).toBe('../../local/check.sh');
  });

  it('puts back a hook in the folder of core.hooksPath', async () => {
    git(fx.cloneDir, 'config', 'core.hooksPath', '.husky/_');
    write('.husky/_/.gitignore', '*');
    write('.husky/_/pre-commit', '#!/bin/sh\n', 0o755);
    startWork();
    write('.husky/_/pre-commit', 'evil', 0o755);

    expect(await propose()).toMatchObject(refused);
    expect(read('.husky/_/pre-commit')).toBe('#!/bin/sh\n');
  });

  it('accepts a change when core.hooksPath is the workspace itself', async () => {
    git(fx.cloneDir, 'config', 'core.hooksPath', '.');
    startWork();
    write('README.md', 'edited\n');

    expect(await propose({ targets: ['README.md'] })).toMatchObject({ ok: true });
  });

  it('refuses a change whose build changes the settings', async () => {
    const before = read('.git/config');
    startWork();
    write('README.md', 'edited\n');

    const result = await propose({ targets: ['README.md'], buildCommand: 'git config core.hooksPath evil' });

    expect(result).toMatchObject(refused);
    expect(read('.git/config')).toBe(before);
    expect(commands.some((command) => command.startsWith('commit'))).toBe(false);
  });

  it('commits and pushes when the settings did not change', async () => {
    startWork();
    write('README.md', 'edited\n');

    expect(await propose({ targets: ['README.md'] })).toMatchObject({ ok: true, pushed: true });
    expect(refusals()).toHaveLength(0);
  });

  it('runs no git command when the git folder was replaced', async () => {
    startWork();
    renameSync(at('.git'), at('moved'));
    write('.git', 'gitdir: moved\n');

    await expect(propose()).rejects.toThrow('was moved or replaced');
    expect(commands).toEqual([]);
  });

  it('starts no new work until a replaced git folder is back', () => {
    const work = startWork();
    renameSync(at('.git'), at('moved'));
    watch.endAgentWork(work);

    expect(() => startWork()).toThrow('was moved or replaced');
    renameSync(at('moved'), at('.git'));
    expect(() => startWork()).not.toThrow();
  });

  it('puts the settings back when the work ends without a proposal', () => {
    const before = read('.git/config');
    const work = startWork();
    write('.git/config', 'evil');

    watch.endAgentWork(work);

    expect(read('.git/config')).toBe(before);
    expect(refusals()).toMatchObject([{ instanceId: 'inst-1', data: { ruleId: 'platform.git-metadata' } }]);
  });

  it('keeps a change that the owner makes between two pieces of work', async () => {
    watch.endAgentWork(startWork());
    git(fx.cloneDir, 'config', 'pull.rebase', 'true');
    startWork();

    expect(await propose()).toEqual({ ok: false, detail: 'no changes' });
    expect(read('.git/config')).toContain('rebase = true');
  });

  it('puts back what one agent changed while another one starts and ends', () => {
    const before = read('.git/config');
    const first = startWork();
    write('.git/config', 'evil');
    const second = workIn(fx.cloneDir, 'inst-2');

    watch.startAgentWork(second);
    watch.endAgentWork(second);
    write('.git/config', 'evil again');
    watch.endAgentWork(first);

    expect(read('.git/config')).toBe(before);
  });

  it('watches the shared settings of a linked worktree', async () => {
    const worktree = at('../linked');
    git(fx.cloneDir, 'worktree', 'add', '-q', worktree);
    const before = read('.git/config');
    startWork(worktree);
    write('.git/config', `${before}[core]\n\tsshCommand = evil\n`);

    expect(await propose({ workspacePath: worktree })).toMatchObject(refused);
    expect(read('.git/config')).toBe(before);
  });

  it('removes a new repository between the workspace and the real one', async () => {
    write('site/index.html', 'home');
    startWork(at('site'));
    git(at('site'), 'init', '-q');

    expect(await propose({ workspacePath: at('site') })).toMatchObject(refused);
    expect(existsSync(at('site/.git'))).toBe(false);
  });

  it('puts back the settings of a submodule', async () => {
    git(fx.cloneDir, 'submodule', '--quiet', 'add', fx.bareOrigin, 'libs/sub');
    git(fx.cloneDir, 'commit', '-qm', 'submodule');
    const before = read('.git/modules/libs/sub/config');
    startWork();
    write('.git/modules/libs/sub/config', `${before}[core]\n\tfsmonitor = evil\n`);

    expect(await propose()).toMatchObject(refused);
    expect(read('.git/modules/libs/sub/config')).toBe(before);
  });

  it('puts back the shared settings when work starts in a second workspace of the repository', () => {
    const before = read('.git/config');
    write('site/index.html', 'home');
    const first = startWork();
    write('.git/config', `${before}[core]\n\tsshCommand = evil\n`);

    const second = startWork(at('site'));
    watch.endAgentWork(first);
    watch.endAgentWork(second);

    expect(read('.git/config')).toBe(before);
  });

  it('puts back the shared settings before a git command in a second workspace of the repository', async () => {
    const before = read('.git/config');
    write('site/index.html', 'home');
    startWork();
    write('.git/config', `${before}[core]\n\tsshCommand = evil\n`);

    await service.preflight({ workspacePath: at('site'), publishBranch: 'main' });

    expect(read('.git/config')).toBe(before);
  });
});
