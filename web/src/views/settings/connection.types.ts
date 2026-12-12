export type ConnectionStatus = 'missing' | 'connected' | 'reconnect_needed';

export interface ConnectionSummary {
  provider: string;
  status: ConnectionStatus;
  requiredScopes: string[];
  grantedScopes: string[];
  usingPacks: string[];
}