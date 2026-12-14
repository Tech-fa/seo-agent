import type { IViewsService } from '../src/core/views/views.service.interface';

export function stubViewsService(): IViewsService {
  return {
    moduleId: 'views',
    listForInstance: () => [],
    get: () => null,
    validateWrite: () => ({ ok: false, errors: [] }),
    writeForInstance: () => {
      throw new Error('stubViewsService: writeForInstance not implemented');
    },
    runQuery: () => [],
  };
}