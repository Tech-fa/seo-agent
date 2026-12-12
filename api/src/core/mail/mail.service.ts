import { Injectable } from '@nestjs/common';
import type { IMailService } from './mail.service.interface';

@Injectable()
export class MailService implements IMailService {
  readonly moduleId = 'mail' as const;
}
