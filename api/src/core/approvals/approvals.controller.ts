import {
  BadRequestException,
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Post,
} from '@nestjs/common';
import { ApprovalsService } from './approvals.service';
import type { ApprovalDraftPatch } from './approval.types';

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
    @Body() body: { draftPatch?: ApprovalDraftPatch },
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

  @Post(':id/maybe-sent')
  decideMaybeSent(@Param('id') id: string, @Body() body: { sendAgain?: boolean }) {
    const current = this.approvals.get(id);
    if (!current) {
      throw new NotFoundException({
        code: 'APPROVAL_NOT_FOUND',
        message: 'Approval not found',
      });
    }
    // A missing answer must not count as "do not send again": that cannot be undone.
    if (typeof body?.sendAgain !== 'boolean') {
      throw new BadRequestException('sendAgain must be true or false');
    }
    return this.approvals.decideMaybeSent(id, body.sendAgain);
  }
}
