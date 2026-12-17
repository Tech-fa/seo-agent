import type { IConnectionsService } from '../../../core/sdk';
import type { PsiClient, PsiStrategy } from './types';

export function createPsiClient(connections: IConnectionsService): PsiClient {
  return {
    async runPageSpeed(url: string, strategy: PsiStrategy): Promise<unknown> {
      const apiKey = connections.getPageSpeedInsightsApiKey();
      if (!apiKey) {
        throw new Error('page_speed_api_key_missing');
      }
      const params = new URLSearchParams({
        url,
        strategy,
        key: apiKey,
        category: 'performance',
      });
      const endpoint = `https://www.googleapis.com/pagespeedonline/v5/runPagespeed?${params}`;
      const res = await fetch(endpoint);
      if (!res.ok) {
        throw new Error(`psi_http_${res.status}`);
      }
      return res.json();
    },
  };
}