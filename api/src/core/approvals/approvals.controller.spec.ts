import { BadRequestException } from '@nestjs/common';
import { ApprovalsController } from './approvals.controller';
import type { ApprovalsService } from './approvals.service';

describe('POST /api/approvals/:id/maybe-sent', () => {
  const createController = () => {
    const decideMaybeSent = jest.fn();
    const approvals = { get: () => ({ id: 'a1', status: 'maybe_sent' }), decideMaybeSent };
    return {
      controller: new ApprovalsController(approvals as unknown as ApprovalsService),
      decideMaybeSent,
    };
  };

  it.each([[undefined], [{}], [{ sendAgain: 'true' }]])(
    'refuses %j and leaves the email waiting for a decision',
    (body) => {
      const { controller, decideMaybeSent } = createController();

      expect(() => controller.decideMaybeSent('a1', body as never)).toThrow(BadRequestException);
      expect(decideMaybeSent).not.toHaveBeenCalled();
    },
  );

  it.each([true, false])('passes on the decision %s', (sendAgain) => {
    const { controller, decideMaybeSent } = createController();

    controller.decideMaybeSent('a1', { sendAgain });

    expect(decideMaybeSent).toHaveBeenCalledWith('a1', sendAgain);
  });
});
