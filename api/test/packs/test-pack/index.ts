import { defineAgentPack } from '../../../src/core/sdk';

export const testPack = defineAgentPack({
  manifest: {
    id: 'test-pack',
    name: 'Test pack',
    version: '1.0.0',
    description: 'Exercises every pack contribution type for contract tests.',
    rolePrompt: 'You are the test agent used only in automated tests.',
    blockedUrlPatterns: ['https://blocked.example/*'],
    requires: {
      git: true,
      connections: [{ provider: 'google', scopes: ['openid'] }],
      capabilities: ['store', 'browser'],
    },
  },
  settingsSchema: {
    type: 'object',
    properties: {
      note: { type: 'string', default: 'hello' },
    },
  },
  seedTasks: [
    {
      slug: 'sample_task',
      name: 'Sample task',
      group: 'tests',
      instructions: 'Do something small.',
      doneLooksLike: 'Done.',
      allowedTools: ['echo'],
      limits: {
        cooldownHours: 1,
        budgetKey: 'runs',
        actionType: 'noop',
      },
      seedVersion: 1,
    },
  ],
  tools: [
    {
      name: 'echo',
      description: 'Returns the input message.',
      inputSchema: {
        type: 'object',
        properties: { message: { type: 'string' } },
        required: ['message'],
      },
      readOnly: true,
      handler: async (_ctx, input) => input,
    },
    {
      name: 'write',
      description: 'Writes an item document for tool allowlist tests.',
      inputSchema: {
        type: 'object',
        properties: { text: { type: 'string' } },
      },
      handler: async (ctx, input) =>
        ctx.store.put('test_pack_items', {
          id: `item-${Date.now()}`,
          text: (input as { text?: string }).text ?? '',
        }),
    },
  ],
  summaryProviders: [
    {
      id: 'stats',
      title: 'Test stats',
      summarize: async () => 'stats: ok',
    },
  ],
  headlineProvider: {
    headline: async () => ({
      label: 'Test headline',
      value: '42',
      trend: 'up' as const,
    }),
  },
  weeklySummaryProvider: {
    title: 'Test figures',
    lines: async () => ['figures: 42'],
  },
  guardRules: [
    {
      id: 'no-tmp',
      description: 'Refuse changes under tmp/',
      check: ({ diff }) => !diff.includes('tmp/'),
    },
    {
      id: 'no-forbidden-marker',
      description: 'Refuse FORBIDDEN_MARKER in diff',
      mandatory: true,
      check: ({ diff }) => !diff.includes('FORBIDDEN_MARKER'),
    },
  ],
  actionTypes: [
    {
      id: 'noop',
      label: 'No-op',
      defaultApproval: 'auto',
      budgetKey: 'runs',
    },
    {
      id: 'approval_action',
      label: 'Approval test action',
      defaultApproval: 'approve',
      budgetKey: 'runs',
    },
  ],
  actionExecutors: [
    {
      actionTypeId: 'approval_action',
      execute: async (ctx) => {
        ctx.store.put('test_pack_items', {
          id: `approval-${Date.now()}`,
          executed: true,
          ...(ctx.draft as Record<string, unknown>),
        });
        return { ok: true };
      },
    },
  ],
  budgets: [
    {
      key: 'runs',
      period: 'day',
      default: 10,
    },
  ],
  evaluators: [
    {
      changeKind: 'noop-change',
      baseline: async () => ({}),
      isLive: async () => true,
      window: async () => ({
        startAt: new Date().toISOString(),
        endAt: new Date().toISOString(),
      }),
      verdict: async () => 'keep' as const,
    },
  ],
  discoveryTask: { taskSlug: 'sample_task' },
  seedViews: [
    {
      slug: 'dashboard',
      title: 'Test dashboard',
      seedVersion: 1,
      body: { widgets: [] },
    },
  ],
  viewableCollections: [
    { name: 'items', description: 'Items readable in views' },
  ],
  jobs: [
    {
      id: 'heartbeat',
      schedule: '0 * * * *',
      run: async () => undefined,
    },
  ],
  eligibilityRules: [
    {
      id: 'always',
      description: 'Always eligible in tests',
      check: () => true,
    },
  ],
});

export default testPack;