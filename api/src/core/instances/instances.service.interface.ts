/** Public contract for the `instances` core module. */
export interface IInstancesService {
  readonly moduleId: 'instances';

  /** Pause every instance on this workspace when the workspace is paused. */
  pauseInstancesForWorkspace(workspaceId: string): void;

  /** Resume instances that were paused only because the workspace was paused. */
  resumeInstancesForWorkspace(workspaceId: string): void;

  /** Archive instances and close their sessions when the workspace is archived. */
  archiveInstancesForWorkspace(workspaceId: string): void;
}