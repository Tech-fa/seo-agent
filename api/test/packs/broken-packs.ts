import { defineAgentPack } from '../../src/core/sdk';

export const badIdPack = defineAgentPack({
  manifest: {
    id: 'BAD_ID',
    name: 'Bad id',
    version: '1.0.0',
    description: 'Invalid kind id.',
    rolePrompt: 'N/A',
    requires: {},
  },
});

export const toolWithoutSchemaPack = defineAgentPack({
  manifest: {
    id: 'no-schema',
    name: 'No schema',
    version: '1.0.0',
    description: 'Tool missing input schema.',
    rolePrompt: 'N/A',
    requires: {},
  },
  tools: [
    {
      name: 'broken',
      description: 'Broken tool',
      inputSchema: undefined as unknown as Record<string, unknown>,
      handler: async () => ({}),
    },
  ],
});

export const sdkV2Pack = defineAgentPack({
  sdkVersion: 2,
  manifest: {
    id: 'future',
    name: 'Future SDK',
    version: '1.0.0',
    description: 'Declares SDK 2.',
    rolePrompt: 'N/A',
    requires: {},
  },
});