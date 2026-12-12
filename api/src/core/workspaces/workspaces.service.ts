import { Injectable } from '@nestjs/common';
import type { IWorkspacesService } from './workspaces.service.interface';

@Injectable()
export class WorkspacesService implements IWorkspacesService {
  readonly moduleId = 'workspaces' as const;
}
