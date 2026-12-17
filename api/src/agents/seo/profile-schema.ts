const seoDiscoveryShape = {
  type: 'object',
  additionalProperties: false,
  properties: {
    domain: {
      type: 'object',
      additionalProperties: false,
      required: ['value', 'evidence'],
      properties: {
        value: { type: 'string', minLength: 1 },
        evidence: {
          type: 'array',
          minItems: 1,
          items: {
            type: 'object',
            required: ['kind', 'detail'],
            properties: {
              kind: { type: 'string' },
              detail: { type: 'string' },
            },
          },
        },
      },
    },
    framework: { type: 'string', minLength: 1 },
    rendering: {
      type: 'string',
      enum: ['static', 'ssr', 'spa', 'mixed'],
    },
    sources: {
      type: 'object',
      additionalProperties: false,
      required: [
        'titles',
        'meta',
        'canonical',
        'jsonld',
        'links',
        'sitemap',
      ],
      properties: {
        titles: { type: 'array', items: { type: 'string' } },
        meta: { type: 'array', items: { type: 'string' } },
        canonical: { type: 'array', items: { type: 'string' } },
        jsonld: { type: 'array', items: { type: 'string' } },
        links: { type: 'array', items: { type: 'string' } },
        sitemap: { type: 'array', items: { type: 'string' } },
      },
    },
    buildCommand: { type: 'string', minLength: 1 },
    pages: {
      type: 'array',
      minItems: 1,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['path', 'sourceFiles'],
        properties: {
          path: { type: 'string', minLength: 1 },
          sourceFiles: {
            type: 'array',
            minItems: 1,
            items: { type: 'string', minLength: 1 },
          },
          template: { type: 'string' },
          dynamic: { type: 'boolean' },
        },
      },
    },
    lastDiscoveryAt: { type: 'string' },
  },
  required: [
    'domain',
    'framework',
    'rendering',
    'sources',
    'buildCommand',
    'pages',
  ],
} as const;

/** Instance profile.patch keys validated by profile.write. */
export const seoProfileSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    seoDiscovery: seoDiscoveryShape,
    changedFilesSinceDiscovery: { type: 'integer', minimum: 0 },
    lastDiscoveryAt: { type: 'string' },
  },
} as const;

export const seoDiscoveryProfileSchema = seoDiscoveryShape;