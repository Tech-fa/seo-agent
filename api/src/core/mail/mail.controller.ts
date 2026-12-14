import { Body, Controller, Get, Patch, Post } from '@nestjs/common';
import { StoreService } from '../store/store.service';
import { MailService } from './mail.service';
import {
  patchPlatformMailSettings,
  readPlatformMailSettings,
} from './platform-mail-settings';

@Controller('mail')
export class MailController {
  constructor(
    private readonly mail: MailService,
    private readonly store: StoreService,
  ) {}

  @Get('settings')
  getSettings() {
    return readPlatformMailSettings(this.store);
  }

  @Patch('settings')
  patchSettings(
    @Body()
    body: {
      alertEmail?: string;
      mailSenderName?: string;
      mailOptOutLine?: string;
    },
  ) {
    return patchPlatformMailSettings(this.store, body);
  }

  @Post('test-alert')
  async testAlert() {
    const result = await this.mail.sendTestAlert();
    return { ok: true, messageId: result.messageId };
  }
}