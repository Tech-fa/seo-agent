import type { PackGuardContext } from '../../../core/sdk';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkNewPageQualityGate, newPageSourcePath, targetPagePath } from './quality-gate';
import { evaluateNewPageQuality } from './quality';
import type { NewPageDraftContent } from './types';

function longBody(words: number, prefix = 'word'): string {
  return Array.from({ length: words }, (_, i) => `${prefix}${i}`).join(' ');
}

function baseDraft(overrides: Partial<NewPageDraftContent> = {}): NewPageDraftContent {
  return {
    pagePath: '/new-topic',
    title: 'Unique new topic guide',
    metaDescription: 'A unique meta description for the new topic page.',
    h1: 'New topic guide',
    bodyText: longBody(320, 'newtopic'),
    bodyWordCount: 320,
    paragraphs: [longBody(120, 'newtopic'), longBody(120, 'newtopicb')],
    ...overrides,
  };
}

function existingTemplate(): NewPageDraftContent {
  const body = longBody(350);
  return {
    pagePath: '/existing',
    title: 'Existing page title',
    metaDescription: 'Existing meta',
    h1: 'Existing H1',
    bodyText: body,
    bodyWordCount: 350,
    paragraphs: [body],
  };
}

function ctxForDraft(
  draft: NewPageDraftContent,
  extra: Partial<PackGuardContext> = {},
): PackGuardContext {
  return {
    workspacePath: '/tmp/unused',
    diff: '+sitemap\n+/new-topic',
    guardSupplement: {
      proposeChangeKind: 'newPage',
      proposeTargets: [draft.pagePath],
      newPageDraft: draft,
      inboundLinkCount: 2,
      existingPages: [existingTemplate()],
    },
    entries: [{ path: 'pages/new-topic.html', change: 'added' }],
    instanceProfile: {
      seoDiscovery: {
        value: {
          pages: [{ path: '/new-topic', sourceFiles: ['pages/new-topic.html'] }],
          sources: {
            titles: [],
            meta: [],
            canonical: [],
            jsonld: [],
            links: [],
            sitemap: ['public/sitemap.xml'],
          },
        },
      },
    },
    ...extra,
  };
}

describe('newpage quality gate (AC-2)', () => {
  it('refuses four invalid drafts and passes a compliant page', () => {
    const refused = [
      evaluateNewPageQuality({
        draft: baseDraft({ bodyWordCount: 200, bodyText: longBody(200) }),
        sitemapIncludesPage: true,
        inboundLinkCount: 2,
        existingPages: [existingTemplate()],
      }),
      evaluateNewPageQuality({
        draft: baseDraft({
          paragraphs: [existingTemplate().paragraphs[0]!],
        }),
        sitemapIncludesPage: true,
        inboundLinkCount: 2,
        existingPages: [existingTemplate()],
      }),
      evaluateNewPageQuality({
        draft: baseDraft(),
        sitemapIncludesPage: true,
        inboundLinkCount: 1,
        existingPages: [existingTemplate()],
      }),
      evaluateNewPageQuality({
        draft: baseDraft({
          bodyText: `${existingTemplate().bodyText} extra unique tail ${longBody(20)}`,
          bodyWordCount: 370,
        }),
        sitemapIncludesPage: true,
        inboundLinkCount: 2,
        existingPages: [existingTemplate()],
      }),
    ];
    expect(refused.filter((r) => !r.ok)).toHaveLength(4);

    const compliant = baseDraft();
    expect(
      evaluateNewPageQuality({
        draft: compliant,
        sitemapIncludesPage: true,
        inboundLinkCount: 2,
        existingPages: [existingTemplate()],
      }).ok,
    ).toBe(true);
    expect(checkNewPageQualityGate(ctxForDraft(compliant))).toBe(true);
  });

  it('checks the added page when an existing page is named first', () => {
    const ctx = (targets: string[], entries: PackGuardContext['entries']): PackGuardContext => ({
      workspacePath: '/tmp/unused',
      diff: '',
      entries,
      guardSupplement: { proposeTargets: targets },
      instanceProfile: {
        seoDiscovery: { value: { pages: [{ path: '/about', sourceFiles: ['about.html'] }] } },
      },
    });
    const added = [
      { path: 'about.html', change: 'modified' as const },
      { path: 'pages/new-topic.html', change: 'added' as const },
    ];
    expect(targetPagePath(ctx(['/about', '/new-topic'], added))).toBe('/new-topic');
    expect(targetPagePath(ctx(['/about', '/contact'], added.slice(0, 1)))).toBe('/about');
  });

  it('takes the added page, not a part added before it', () => {
    const dir = mkdtempSync(join(tmpdir(), 'page-source-'));
    writeFileSync(join(dir, 'a-table.html'), '<div>Small and large</div>');
    writeFileSync(join(dir, 'sizing.html'), '<h1>Sizing</h1>');
    const ctx: PackGuardContext = {
      workspacePath: dir,
      diff: '',
      entries: [
        { path: 'a-table.html', change: 'added' },
        { path: 'sizing.html', change: 'added' },
      ],
    };
    try {
      expect(newPageSourcePath(ctx, { pages: [] } as never, '/sizing')).toBe('sizing.html');
    } finally {
      rmSync(dir, { recursive: true });
    }
  });
});
