import type { IAgentsService } from '../agents/agents.service.interface';
import { NOT_MEASURED } from '../sdk/not-measured';
import type { PackViewableCollectionContext } from '../sdk/pack-types';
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

/** Fields the pack says nothing records for this instance right now. */
export function unmeasuredFields(
  collection: string,
  kindId: string,
  agents: IAgentsService,
  ctx: PackViewableCollectionContext,
): string[] {
  const entry = agents
    .getViewableCollections(kindId)
    .find((candidate) => candidate.namespacedName === collection);
  return entry?.unmeasuredFields?.(ctx) ?? [];
}

/** Shows the zeros of those fields as "not measured". Figures above zero stay. */
export function showUnmeasured<T extends Record<string, unknown>>(
  rows: T[],
  fields: string[],
): T[] {
  const zeros = (row: T): string[] => fields.filter((field) => row[field] === 0);
  return rows.map((row) => ({
    ...row,
    ...Object.fromEntries(zeros(row).map((field) => [field, NOT_MEASURED])),
  }));
}
