import type { IStoreService } from '../../../core/sdk';
import type { SeoPsiDocument } from './types';

export const SEO_PSI_COLLECTION = 'seo_psi';

export function storePsiDocument(
  store: IStoreService,
  doc: SeoPsiDocument,
): void {
  store.put(SEO_PSI_COLLECTION, { ...doc });
}