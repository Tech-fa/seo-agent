import { defineAgentPack } from '../../src/core/sdk';

function minimalPack(id: string) {
  return defineAgentPack({
    manifest: {
      id,
      name: id,
      version: '1.0.0',
      description: 'Namespacing fixture',
      rolePrompt: 'N/A',
      requires: {},
    },
    tools: [
      {
        name: 'report',
        description: 'Report',
        inputSchema: { type: 'object' },
        handler: async () => ({}),
      },
    ],
    viewableCollections: [{ name: 'items' }],
  });
}

export const packA = minimalPack('a');
export const packB = minimalPack('b');