import { Injectable } from '@nestjs/common';
import type { IGitService } from './git.service.interface';

@Injectable()
export class GitService implements IGitService {
  readonly moduleId = 'git' as const;
}
