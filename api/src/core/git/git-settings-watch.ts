import {
  chmodSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { Injectable } from '@nestjs/common';
import type { GuardRefusal } from '../sdk/guard-rule';
import { EventsService } from '../store/events.service';
import { runGit } from '../workspaces/git-facts';
import { PLATFORM_GUARD_RULE } from './guard/platform-rule-ids';

export interface AgentWork {
  workspacePath: string;
  workspaceId: string;
  instanceId: string;
}

type Entry =
  | { kind: 'file'; mode: number; content: Buffer }
  | { kind: 'link'; target: string }
  | { kind: 'folder' }
  /** A device, or a file that cannot be read. */
  | { kind: 'other' };

type Entries = Map<string, Entry>;

interface WatchedPath {
  path: string;
  /** Also everything in the folder. */
  deep: boolean;
}

interface Repository {
  /** Folders that must exist: without them, git would use another repository. */
  gitFolders: string[];
  paths: WatchedPath[];
  before: Entries;
}

interface WatchedWorkspace extends Repository {
  agents: AgentWork[];
}

/** `commondir` is here because it makes git read the settings and hooks of another folder. */
const SETTINGS_FILES = ['config', 'config.worktree', 'commondir'];

const MAX_NAMED_PATHS = 5;

/**
 * Keeps the git settings and hooks from before the work of an agent, and puts them back.
 * The check only reads files, because a git command could already start a program from changed settings.
 */
@Injectable()
export class GitSettingsWatch {
  private readonly workspaces = new Map<string, WatchedWorkspace>();

  constructor(private readonly events: EventsService) {}

  /** Call before an agent gets a prompt. Until `endAgentWork`, its changes of settings and hooks are put back. */
  startAgentWork(work: AgentWork): void {
    this.putBackAndRecord(work.workspacePath);
    const watched = this.workspaces.get(work.workspacePath);
    // A second agent does not start a new copy: what the first one changes must not become the copy.
    if (watched && watched.agents.length > 0) {
      watched.agents.push(work);
      return;
    }
    this.workspaces.set(work.workspacePath, { agents: [work], ...readRepository(work.workspacePath) });
  }

  endAgentWork(work: AgentWork): void {
    const watched = this.workspaces.get(work.workspacePath);
    if (!watched) return;
    let isPutBack = true;
    try {
      this.putBackAndRecord(work.workspacePath);
    } catch (error: unknown) {
      isPutBack = false;
      this.record(work, error instanceof Error ? error.message : String(error));
    }
    watched.agents = watched.agents.filter((agent) => agent !== work);
    // Otherwise the copy stays, and no agent starts before the owner repaired the folder.
    if (isPutBack && watched.agents.length === 0) this.workspaces.delete(work.workspacePath);
  }

  /**
   * For a change that is found outside a proposal, so that no proposal can be refused for it.
   * Workspaces can share a repository, so the work in the other ones is checked too.
   */
  putBackAndRecord(workspacePath: string): void {
    this.putBackOneAndRecord(workspacePath);
    for (const other of this.workspaces.keys()) {
      if (other === workspacePath) continue;
      try {
        this.putBackOneAndRecord(other);
      } catch {
        // Must not stop this workspace. Git commands in the other one stop, and the end of its work records it.
      }
    }
  }

  private putBackOneAndRecord(workspacePath: string): void {
    const refusal = this.putBack(workspacePath);
    if (!refusal) return;
    // Nothing tells which of the agents did it.
    for (const agent of this.workspaces.get(workspacePath)?.agents ?? []) this.record(agent, refusal.message);
  }

  /** Returns the refusal when something was changed. Throws when it cannot be put back: then no git command may run. */
  putBack(workspacePath: string): GuardRefusal | null {
    const changed = this.putBackPaths(workspacePath);
    if (changed.length === 0) return null;
    const named = changed.slice(0, MAX_NAMED_PATHS).join(', ');
    const more = changed.length - MAX_NAMED_PATHS;
    return {
      ruleId: PLATFORM_GUARD_RULE.GIT_METADATA,
      message: `Git settings or hooks were changed, and are put back: ${named}${more > 0 ? ` and ${more} more` : ''}`,
    };
  }

  private record({ workspaceId, instanceId }: AgentWork, message: string): void {
    this.events.record({ workspaceId, instanceId }, 'guard.refused', {
      ruleId: PLATFORM_GUARD_RULE.GIT_METADATA,
      message,
    });
  }

  private putBackPaths(workspacePath: string): string[] {
    const watched = this.workspaces.get(workspacePath);
    if (!watched) return [];
    for (const folder of watched.gitFolders) {
      if (!isFolder(folder)) {
        throw new Error(`The git folder ${folder} was moved or replaced. Put it back by hand.`);
      }
    }

    const now = readEntries(watched.paths);
    const added = [...now.keys()].filter((path) => !watched.before.has(path));
    const changed = [...watched.before].filter(([path, entry]) => !isSame(entry, now.get(path)));
    if (added.length === 0 && changed.length === 0) return [];
    // First remove: on a Mac, `PRE-PUSH` and `pre-push` are the same file.
    for (const path of added) rmSync(path, { recursive: true, force: true });
    for (const [path, entry] of changed) writeEntry(path, entry);

    const root = realpathSync(workspacePath);
    return [...added, ...changed.map(([path]) => path)].map((path) => relative(root, path));
  }
}

function readRepository(workspacePath: string): Repository {
  const found = runGit(workspacePath, [
    'rev-parse',
    '--path-format=absolute',
    '--show-toplevel',
    '--git-dir',
    '--git-common-dir',
  ]);
  if (found === null) return { gitFolders: [], paths: [], before: new Map() };
  const [top, gitDir, commonDir] = found.split('\n') as [string, string, string];

  const gitFolders = [...new Set([gitDir, commonDir])];
  const withSettings = [...gitFolders, ...findGitFolders(join(commonDir, 'modules'))];
  const paths: WatchedPath[] = [
    ...dotGitPaths(realpathSync(workspacePath), top),
    ...withSettings.flatMap((folder) => SETTINGS_FILES.map((name) => ({ path: join(folder, name), deep: false }))),
  ];

  const hookFolders = withSettings.map((folder) => join(folder, 'hooks'));
  // This one follows `core.hooksPath`.
  const configured = runGit(top, ['rev-parse', '--path-format=absolute', '--git-path', 'hooks']);
  if (configured) hookFolders.push(configured);
  for (const folder of hookFolders) {
    paths.push({ path: folder, deep: false });
    const real = realPathOrNull(folder);
    if (!real) {
      paths.push({ path: folder, deep: true });
    } else if (!isInside(top, real)) {
      // Not for a folder that holds the repository: every file would be a hook.
      paths.push({ path: real, deep: true });
    }
  }

  // A hook can be a link to a script elsewhere.
  for (const [path, entry] of readEntries(paths)) {
    const target = entry.kind === 'link' ? realPathOrNull(path) : null;
    if (target && statSync(target).isFile()) paths.push({ path: target, deep: false });
  }
  return { gitFolders, paths, before: readEntries(paths) };
}

/** `.git` of the repository, and the places between it and the workspace where a new `.git` would win. */
function dotGitPaths(workspace: string, top: string): WatchedPath[] {
  const paths = [{ path: join(top, '.git'), deep: false }];
  for (let folder = workspace; folder !== top && isInside(folder, top); folder = dirname(folder)) {
    paths.push({ path: join(folder, '.git'), deep: false });
  }
  return paths;
}

/** The repositories of submodules. Their names can hold slashes, and they can have submodules too. */
function findGitFolders(folder: string): string[] {
  if (!isFolder(folder)) return [];
  const entries = readdirSync(folder, { withFileTypes: true });
  if (entries.some((entry) => entry.name === 'HEAD')) {
    return [folder, ...findGitFolders(join(folder, 'modules'))];
  }
  return entries.filter((entry) => entry.isDirectory()).flatMap((entry) => findGitFolders(join(folder, entry.name)));
}

function readEntries(paths: WatchedPath[]): Entries {
  const entries: Entries = new Map();
  const read = ({ path, deep }: WatchedPath): void => {
    const entry = readEntry(path);
    if (!entry) return;
    entries.set(path, entry);
    if (deep && entry.kind === 'folder') {
      for (const name of readdirSync(path)) read({ path: join(path, name), deep });
    }
  };
  paths.forEach(read);
  return entries;
}

/** Does not follow links: a new link could lead to files of the owner, which must not be removed. */
function readEntry(path: string): Entry | null {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat) return null;
  if (stat.isDirectory()) return { kind: 'folder' };
  if (stat.isSymbolicLink()) return { kind: 'link', target: readlinkSync(path) };
  if (!stat.isFile()) return { kind: 'other' };
  try {
    return { kind: 'file', mode: stat.mode & 0o777, content: readFileSync(path) };
  } catch {
    return { kind: 'other' };
  }
}

function isSame(before: Entry, now: Entry | undefined): boolean {
  if (before.kind === 'file' && now?.kind === 'file') {
    return before.mode === now.mode && before.content.equals(now.content);
  }
  if (before.kind === 'link' && now?.kind === 'link') return before.target === now.target;
  return before.kind === now?.kind;
}

function writeEntry(path: string, entry: Entry): void {
  if (entry.kind === 'other') throw new Error(`Cannot put back ${path}. Put it back by hand.`);
  // Removed first, so that nothing is written through a link.
  rmSync(path, { recursive: true, force: true });
  mkdirSync(dirname(path), { recursive: true });
  if (entry.kind === 'folder') {
    mkdirSync(path);
  } else if (entry.kind === 'link') {
    symlinkSync(entry.target, path);
  } else {
    writeFileSync(path, entry.content);
    chmodSync(path, entry.mode);
  }
}

function isFolder(path: string): boolean {
  return lstatSync(path, { throwIfNoEntry: false })?.isDirectory() ?? false;
}

function realPathOrNull(path: string): string | null {
  try {
    return realpathSync(path);
  } catch {
    return null;
  }
}

function isInside(path: string, folder: string): boolean {
  return path === folder || path.startsWith(`${folder}/`);
}
