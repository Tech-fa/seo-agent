import { Injectable } from '@nestjs/common';
import type { IApprovalsService } from './approvals.service.interface';

@Injectable()
export class ApprovalsService implements IApprovalsService {
  readonly moduleId = 'approvals' as const;
}
