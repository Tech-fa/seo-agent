import { Injectable } from '@nestjs/common';
import type { IStoreService } from './store.service.interface';

@Injectable()
export class StoreService implements IStoreService {
  readonly moduleId = 'store' as const;
}
