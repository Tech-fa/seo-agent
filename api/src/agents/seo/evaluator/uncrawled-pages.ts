import type { IStoreService, PackChangeSnapshot } from '../../../core/sdk';
import { pageUrlFromChange } from './baseline';
import { knownFirstCrawl } from './window';

/** The pages of the agent's observed changes for which no crawl since they went live is known. */
export function findUncrawledChangedPages(store: IStoreService, instanceId: string): string[] {
  const observed = store.find('changes', {
    instanceId,
    filters: [{ path: 'state', op: 'eq', value: 'observing' }],
  }) as unknown as PackChangeSnapshot[];
  const pages = new Set<string>();
  for (const change of observed) {
    const pageUrl = pageUrlFromChange(change);
    const liveAtIso = change.liveAt;
    if (liveAtIso && !knownFirstCrawl({ store, instanceId, pageUrl, liveAtIso, window: change.window })) {
      pages.add(pageUrl);
    }
  }
  return [...pages];
}
