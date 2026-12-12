export const CONNECTIONS_COLLECTION = 'connections' as const;

export type ConnectionStatus = 'missing' | 'connected' | 'reconnect_needed';

export interface ConnectionDocumentBody {
  provider: string;
  status: ConnectionStatus;
  grantedScopes: string[];
  connectedAt?: string;
}

export interface ConnectionListItem {
  provider: string;
  status: ConnectionStatus;
  requiredScopes: string[];
  grantedScopes: string[];
  usingPacks: string[];
}