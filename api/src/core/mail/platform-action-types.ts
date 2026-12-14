import type { ApprovalMode } from '../sdk/pack-types';

export const MAIL_SEND_ACTION_TYPE = 'mail.send' as const;

export const PLATFORM_ACTION_TYPES: {
  id: string;
  defaultApproval: ApprovalMode;
}[] = [
  { id: MAIL_SEND_ACTION_TYPE, defaultApproval: 'approve' },
];