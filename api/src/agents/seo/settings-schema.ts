export const seoSettingsSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    searchConsoleProperty: { type: 'string', default: '' },
    searchConsoleForceRefresh: { type: 'boolean', default: false },
    ga4Property: { type: 'string', default: '' },
    brandWords: {
      type: 'array',
      items: { type: 'string' },
      default: [],
      title: 'Brand words',
      description:
        'Names people search for when they already know the business, one in each field, such as Acme Roofing and a common misspelling. They split brand searches from the others.',
    },
    acceptedHosts: {
      type: 'array',
      items: { type: 'string' },
      default: [],
      title: 'Accepted hosts',
      description:
        'Other hosts this site may name as its own address, such as shop.example.com, one in each field. The next crawl no longer reports them as a wrong domain.',
    },
    budgets: {
      type: 'object',
      additionalProperties: false,
      properties: {
        pageChangesPerDay: { type: 'integer', minimum: 0, default: 2 },
        newPagesPerWeek: { type: 'integer', minimum: 0, default: 1 },
        outreachPerDay: { type: 'integer', minimum: 0, default: 3 },
        indexingRequestsPerDay: { type: 'integer', minimum: 0, default: 10 },
      },
      default: {
        pageChangesPerDay: 2,
        newPagesPerWeek: 1,
        outreachPerDay: 3,
        indexingRequestsPerDay: 10,
      },
    },
    measurementThresholds: {
      type: 'object',
      additionalProperties: false,
      properties: {
        positionWorsenBeyondControl: { type: 'number', default: 3 },
        clicksDropPercentBeyondControl: { type: 'number', default: 25 },
        minImpressionsInWindow: { type: 'integer', default: 100 },
      },
      default: {
        positionWorsenBeyondControl: 3,
        clicksDropPercentBeyondControl: 25,
        minImpressionsInWindow: 100,
      },
    },
    approvalModes: {
      type: 'object',
      additionalProperties: false,
      properties: {
        pageChange: { type: 'string', enum: ['auto', 'approve'], default: 'auto' },
        newPage: { type: 'string', enum: ['auto', 'approve'], default: 'approve' },
        directorySubmission: {
          type: 'string',
          enum: ['auto', 'approve'],
          default: 'approve',
        },
        outreach: { type: 'string', enum: ['auto', 'approve'], default: 'approve' },
        requestIndexing: {
          type: 'string',
          enum: ['auto', 'approve'],
          default: 'auto',
        },
      },
      default: {
        pageChange: 'auto',
        newPage: 'approve',
        directorySubmission: 'approve',
        outreach: 'approve',
        requestIndexing: 'auto',
      },
    },
  },
} as const;