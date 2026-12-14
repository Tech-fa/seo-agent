import type { ApprovalMode } from '../sdk/pack-types';

export const REPO_CHANGE_ACTION_TYPE = 'repo.change' as const;
export const MAIL_SEND_ACTION_TYPE = 'mail.send' as const;
export const BROWSER_SUBMIT_ACTION_TYPE = 'browser.submit' as const;
export const CHANGE_REVERT_ACTION_TYPE = 'change.revert' as const;

export const PLATFORM_ACTION_TYPES: {
  id: string;
  defaultApproval: ApprovalMode;
}[] = [
  { id: REPO_CHANGE_ACTION_TYPE, defaultApproval: 'approve' },
  { id: MAIL_SEND_ACTION_TYPE, defaultApproval: 'approve' },
  { id: BROWSER_SUBMIT_ACTION_TYPE, defaultApproval: 'approve' },
  { id: CHANGE_REVERT_ACTION_TYPE, defaultApproval: 'auto' },
];