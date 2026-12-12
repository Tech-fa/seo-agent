import { Injectable } from '@nestjs/common';
import type { IBrowserService } from './browser.service.interface';

@Injectable()
export class BrowserService implements IBrowserService {
  readonly moduleId = 'browser' as const;
}
