/** Public contract for the `git` core module. */
export interface ProposeChangeInput {
  workspaceId: string;
  kindId: string;
  taskSlug: string;
  summary: string;
  changeKind: string;
  targets: string[];
  buildCommand?: string;
}

export interface ProposeChangeResult {
  changeId: string;
  commitSha: string;
  trailer: string;
}

export interface IGitService {
  readonly moduleId: 'git';

  propose(input: ProposeChangeInput): ProposeChangeResult;
}