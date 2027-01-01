import { Body, Controller, Get, Patch, Post } from '@nestjs/common';
import { StoreService } from '../store/store.service';
import { MailService } from './mail.service';
import {
  readPlatformMailSettings,
  type PlatformMailSettings,
} from './platform-mail-settings';
import { saveMailSettings } from './weekly-summary-schedule';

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
  patchSettings(@Body() body: Partial<PlatformMailSettings>) {
    return saveMailSettings(this.store, body, new Date());
  }

  @Post('test-alert')
  async testAlert() {
    const result = await this.mail.sendTestAlert();
    return { ok: true, messageId: result.messageId };
  }
}