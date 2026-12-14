import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Post,
} from '@nestjs/common';
import { ApprovalsService } from './approvals.service';
import type { OutboundMailDraft } from '../mail/mail.service.interface';

@Controller('approvals')
export class ApprovalsController {
  constructor(private readonly approvals: ApprovalsService) {}

  @Get()
  listPending() {
    return { approvals: this.approvals.listPending() };
  }

  @Post(':id/approve')
  async approve(
    @Param('id') id: string,
    @Body() body: { draftPatch?: Partial<OutboundMailDraft> },
  ) {
    const current = this.approvals.get(id);
    if (!current) {
      throw new NotFoundException({
        code: 'APPROVAL_NOT_FOUND',
        message: 'Approval not found',
      });
    }
    const updated = await this.approvals.approve(id, body.draftPatch);
    return updated;
  }

  @Post(':id/reject')
  async reject(@Param('id') id: string, @Body() body: { note: string }) {
    const current = this.approvals.get(id);
    if (!current) {
      throw new NotFoundException({
        code: 'APPROVAL_NOT_FOUND',
        message: 'Approval not found',
      });
    }
    const updated = await this.approvals.reject(id, String(body.note ?? ''));
    return updated;
  }
}