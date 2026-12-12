import { Injectable } from '@nestjs/common';
import type { IViewsService } from './views.service.interface';

@Injectable()
export class ViewsService implements IViewsService {
  readonly moduleId = 'views' as const;
}
