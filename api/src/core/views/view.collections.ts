import type { IAgentsService } from '../agents/agents.service.interface';
import { PLATFORM_VIEW_COLLECTIONS } from './view.types';

export function isViewCollectionAllowed(
  collection: string,
  kindId: string,
  agents: IAgentsService,
): boolean {
  if (
    (PLATFORM_VIEW_COLLECTIONS as readonly string[]).includes(collection)
  ) {
    return true;
  }
  const viewable = agents.getViewableCollections(kindId);
  return viewable.some((entry) => entry.namespacedName === collection);
}