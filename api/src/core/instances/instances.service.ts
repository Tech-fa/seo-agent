import { Injectable } from '@nestjs/common';
import type { IInstancesService } from './instances.service.interface';

@Injectable()
export class InstancesService implements IInstancesService {
  readonly moduleId = 'instances' as const;

  pauseInstancesForWorkspace(workspaceId: string): void {
    void workspaceId;
    /* WI-3005 */
  }

  resumeInstancesForWorkspace(workspaceId: string): void {
    void workspaceId;
    /* WI-3005 */
  }

  archiveInstancesForWorkspace(workspaceId: string): void {
    void workspaceId;
    /* WI-3005 */
  }
}