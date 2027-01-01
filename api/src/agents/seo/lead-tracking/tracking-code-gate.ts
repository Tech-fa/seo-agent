import type { PackGuardContext } from '../../../core/sdk';

export const SEO_TRACKING_CODE_RULE_ID = 'tracking-code-add' as const;

/** Each match is a whole call, address or component, so that two can be compared. */
const TRACKING_CODE = new RegExp(
  [
    // gtag('event', …), window.gtag?.('event', …), window['gtag'](…), fbq('track', …)
    String.raw`\b(?:gtag|fbq|lintrk|sendGAEvent|sendGTMEvent)\b['"\]]*\s*(?:\?\.\s*)?\([^)]*`,
    String.raw`\b(?:ga|hj|clarity)\s*\(\s*['"][^)]*`,
    String.raw`\b(?:ttq|ReactGA)\s*(?:\?\.|\.)\s*\w+\s*\([^)]*`,
    // The word alone may be text on a page.
    String.raw`\b(?:dataLayer|_paq)\b['"\]]*\s*(?:\?\.|\.)\s*push\b[^)]*`,
    String.raw`\b(?:dataLayer|_paq)\b['"\]]*\s*(?:\|\||=)[^);\n]*`,
    String.raw`(?:\/\/|['"])[\w.-]*(?:googletagmanager\.com|google-analytics\.com|connect\.facebook\.net|clarity\.ms|static\.hotjar\.com|snap\.licdn\.com|analytics\.tiktok\.com)[^"'\s<>]*`,
    String.raw`<(?:GoogleAnalytics|GoogleTagManager|MetaPixel|FacebookPixel)\b[^>]*`,
  ].join('|'),
  'g',
);

function trackingCode(lines: string[], sign: '+' | '-'): string[] {
  const text = lines
    .filter((line) => line.startsWith(sign))
    .map((line) => line.slice(1))
    .join('\n');
  return (text.match(TRACKING_CODE) ?? []).map((code) => code.replace(/\s+/g, ''));
}

/** A new script outside the folders where frameworks keep their pages. */
function isNewScript(header: string): boolean {
  const path = /^\+\+\+ "?b\/(.*?)"?\s*$/m.exec(header)?.[1] ?? '';
  return /\.[cm]?[jt]s$/.test(path) && !/(^|\/)(pages|app|routes)\//.test(path);
}

/**
 * Returns false when a change adds tracking code to an existing file, or in a
 * new script. Moving code that was there passes. A new page may carry the tag
 * its siblings have, so new pages pass.
 */
export function checkTrackingCodeGate(
  ctx: Pick<PackGuardContext, 'diff'>,
): boolean {
  return ctx.diff
    .split(/^diff --git /m)
    .slice(1)
    .every((file) => {
      const lines = file.split('\n');
      const start = lines.findIndex((line) => line.startsWith('@@'));
      if (start < 0) {
        return true;
      }
      const header = lines.slice(0, start).join('\n');
      if (/^new file mode /m.test(header) && !isNewScript(header)) {
        return true;
      }
      const removed = trackingCode(lines.slice(start), '-');
      return trackingCode(lines.slice(start), '+').every((code) => {
        const moved = removed.indexOf(code);
        if (moved >= 0) {
          removed.splice(moved, 1);
        }
        return moved >= 0;
      });
    });
}
