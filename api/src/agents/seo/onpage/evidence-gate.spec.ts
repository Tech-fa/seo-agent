import type { PackGuardContext } from '../../../core/sdk';
import {
  checkOnpageEvidenceGate,
  runHasOnpageEvidenceForUrl,
} from './evidence-gate';

function ctx(supplement: Record<string, unknown>): PackGuardContext {
  return {
    workspacePath: '/tmp/site',
    diff: '',
    guardSupplement: supplement,
  };
}

describe('onpage evidence gate (AC-3)', () => {
  it('refuses seo.page proposal without ctrGap evidence for the target URL', () => {
    const allowed = checkOnpageEvidenceGate(
      ctx({
        proposeChangeKind: 'page',
        proposeTargets: ['https://www.example.com/weak'],
        runToolCalls: [
          {
            name: 'seo.onpage_review',
            arguments: { url: 'https://www.example.com/other' },
            resultSummary: '{"url":"https://www.example.com/other","evidence":true}',
          },
        ],
      }),
    );
    expect(allowed).toBe(false);
    expect(
      runHasOnpageEvidenceForUrl(
        [
          {
            name: 'seo.onpage_ctr_gap',
            arguments: { url: 'https://www.example.com/weak' },
            resultSummary: '{"weakTitleOrMeta":true}',
          },
        ],
        'https://www.example.com/weak',
      ),
    ).toBe(true);
  });

  it('allows seo.page proposal when ctrGap evidence matches the URL', () => {
    const allowed = checkOnpageEvidenceGate(
      ctx({
        proposeChangeKind: 'page',
        proposeTargets: ['https://www.example.com/weak'],
        runToolCalls: [
          {
            name: 'seo.onpage_ctr_gap',
            arguments: { url: 'https://www.example.com/weak' },
            resultSummary:
              '{"url":"https://www.example.com/weak","weakTitleOrMeta":true,"evidence":true}',
          },
        ],
      }),
    );
    expect(allowed).toBe(true);
  });
});