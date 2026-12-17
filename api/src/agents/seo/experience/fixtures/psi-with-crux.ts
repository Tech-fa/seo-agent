export const psiWithPoorLcp = {
  loadingExperience: {
    id: 'https://example.com/',
    metrics: {
      LARGEST_CONTENTFUL_PAINT_MS: {
        percentile: 4500,
        category: 'SLOW',
      },
      INTERACTION_TO_NEXT_PAINT: {
        percentile: 150,
        category: 'FAST',
      },
      CUMULATIVE_LAYOUT_SHIFT_SCORE: {
        percentile: 0.05,
        category: 'FAST',
      },
    },
  },
  originLoadingExperience: {
    id: 'https://example.com',
    metrics: {
      LARGEST_CONTENTFUL_PAINT_MS: {
        percentile: 4200,
        category: 'SLOW',
      },
    },
  },
  lighthouseResult: {
    categories: {
      performance: { score: 0.62 },
      accessibility: { score: 0.91 },
      'best-practices': { score: 0.88 },
      seo: { score: 0.95 },
    },
  },
} as const;

export const psiLabOnly = {
  lighthouseResult: {
    categories: {
      performance: { score: 0.78 },
      accessibility: { score: 0.9 },
      'best-practices': { score: 0.85 },
      seo: { score: 0.92 },
    },
  },
} as const;