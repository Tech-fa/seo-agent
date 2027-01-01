import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { collectWorkingTreeDiff, mergeProposeTargets } from './diff-collect';
import { defaultGitExec } from './git-exec';
import { restoreRefusedDiff } from './restore-diff';

describe('restoring the folder after a refused change', () => {
  let repo: string;

  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: 'pipe' });
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), text);
  };
  const read = (path: string) => readFileSync(join(repo, path), 'utf8');
  const has = (path: string) => existsSync(join(repo, path));
  /** What `GitService.propose` does with the targets when the change is refused. */
  const refuse = async (...targets: string[]) => {
    const { entries } = await collectWorkingTreeDiff(defaultGitExec, repo);
    mergeProposeTargets(repo, entries, targets);
    await restoreRefusedDiff(defaultGitExec, repo, entries);
  };

  beforeEach(() => {
    repo = mkdtempSync(join(tmpdir(), 'restore-spec-'));
    git('init', '-q');
    write('index.html', 'home');
    write('src/about.html', 'about');
    write('.gitignore', '.env\n');
    git('add', '.');
    git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qm', 'first');
  });

  afterEach(() => rmSync(repo, { recursive: true, force: true }));

  it('keeps an unchanged file that was only named', async () => {
    write('index.html', 'edited');

    await refuse('index.html', 'src/about.html');

    expect(read('index.html')).toBe('home');
    expect(read('src/about.html')).toBe('about');
    expect(git('status', '--porcelain')).toBe('');
  });

  it('keeps an unchanged file that was named in a roundabout way', async () => {
    await refuse('src/../index.html');

    expect(read('index.html')).toBe('home');
  });

  it('keeps an unchanged file that was named through the hooks folder', async () => {
    await refuse('.git/hooks/../../index.html');

    expect(read('index.html')).toBe('home');
  });

  it('removes a new file when another name leaves the folder and comes back', async () => {
    write('new.html', 'new');

    await refuse('new.html', `../${basename(repo)}/index.html`);

    expect(has('new.html')).toBe(false);
    expect(read('index.html')).toBe('home');
  });

  it('keeps an ignored file, which git cannot bring back', async () => {
    write('.env', 'SECRET=1');

    await refuse('.env');

    expect(read('.env')).toBe('SECRET=1');
  });

  it('keeps the settings of the repository', async () => {
    const config = read('.git/config');

    await refuse('.git/config');

    expect(read('.git/config')).toBe(config);
  });

  it.each(['new.html', 'blog/post/new.html', '[slug].html', '+page.html'])(
    'removes the new file %s',
    async (path) => {
      write(path, 'new');

      await refuse(path);

      expect(has(path)).toBe(false);
    },
  );

  it('removes a new file that git already had on its list', async () => {
    write('staged.html', 'new');
    git('add', 'staged.html');

    await refuse('staged.html');

    expect(has('staged.html')).toBe(false);
  });

  it('removes a new file that was not named', async () => {
    write('new.html', 'new');

    await refuse('index.html');

    expect(has('new.html')).toBe(false);
  });

  it('removes a new file that a new .gitignore hides', async () => {
    write('pub/.gitignore', 'hidden.html');
    write('pub/hidden.html', 'new');

    await refuse('pub/.gitignore', 'pub/hidden.html');

    expect(has('pub/hidden.html')).toBe(false);
    expect(git('status', '--porcelain')).toBe('');
  });

  it('removes the new files of a change with too many paths for one command', async () => {
    write('new.html', 'new');
    const paths = Array.from({ length: 40_000 }, (_, i) => `${'long-folder-name/'.repeat(5)}${i}.html`);
    paths.splice(1000, 0, 'new.html');

    await restoreRefusedDiff(
      defaultGitExec,
      repo,
      paths.map((path) => ({ path, change: 'added' })),
    );

    expect(has('new.html')).toBe(false);
  }, 60_000);

  it('keeps a new file that is not part of the change', async () => {
    write('notes.txt', 'mine');

    await restoreRefusedDiff(defaultGitExec, repo, [{ path: 'index.html', change: 'modified' }]);

    expect(read('notes.txt')).toBe('mine');
  });

  it('goes on when a hook cannot be removed', async () => {
    write('.git/hooks/folder/pre-push', '#!/bin/sh');

    await expect(refuse('.git/hooks/folder')).resolves.toBeUndefined();
  });

  it.each([
    '.git/hooks/pre-push',
    '.git/Hooks/pre-push',
    '.git/modules/sub/hooks/pre-push',
    'w/.git/hooks/pre-push',
  ])(
    'removes the git hook %s, which git does not list',
    async (path) => {
      write(path, '#!/bin/sh');

      await refuse(path);

      expect(has(path)).toBe(false);
    },
  );
});
