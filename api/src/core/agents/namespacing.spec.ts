import { PackRegistry } from './pack-registry';
import { packA, packB } from '../../../test/packs/namespacing-packs';

describe('pack namespacing (AC-2)', () => {
  it('prefixes colliding tool and collection names per kind', () => {
    const registry = new PackRegistry();
    registry.registerAll([packA, packB]);

    expect(registry.getTools('a').map((t) => t.namespacedName)).toEqual([
      'a.report',
    ]);
    expect(registry.getTools('b').map((t) => t.namespacedName)).toEqual([
      'b.report',
    ]);

    expect(
      registry.getViewableCollections('a').map((c) => c.namespacedName),
    ).toEqual(['a_items']);
    expect(
      registry.getViewableCollections('b').map((c) => c.namespacedName),
    ).toEqual(['b_items']);
  });
});