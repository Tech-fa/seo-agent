import { seoGuardRules } from '../guard';
import { SEO_TRACKING_CODE_RULE_ID } from './tracking-code-gate';

function allows(diff: string): boolean {
  const rule = seoGuardRules.find((r) => r.id === SEO_TRACKING_CODE_RULE_ID)!;
  expect(rule.mandatory).toBe(true);
  return rule.check({ workspacePath: '/tmp', diff }) as boolean;
}

function change(lines: string[], path = 'index.html', header = ''): string {
  return [
    `diff --git a/${path} b/${path}`,
    ...(header ? [header] : []),
    `--- a/${path}`,
    `+++ b/${path}`,
    '@@ -1,3 +1,4 @@',
    ...lines,
  ].join('\n');
}

describe('tracking code guard', () => {
  it.each([
    ["+<script>gtag('event', 'generate_lead')</script>"],
    ["+<a href=\"tel:1\" onclick=\"dataLayer.push({event:'call'})\">Call</a>"],
    ['+<script src="https://www.googletagmanager.com/gtm.js?id=GTM-1"></script>'],
    ['+<script src="https://www.google-analytics.com/analytics.js"></script>'],
    ["+window.gtag?.('event', 'generate_lead')"],
    ["+window.dataLayer = window.dataLayer || []"],
    ['+<GoogleAnalytics gaId="G-1" />'],
    ["+sendGAEvent('event', 'lead')"],
    ["+window['gtag']('event', 'lead')"],
    ["+ttq.track('Contact')"],
    ["+hj('event', 'lead')"],
    ["+clarity('event', 'lead')"],
    ["+_paq?.push(['trackEvent'])"],
    ["+var _paq = window._paq || []"],
    ["+ReactGA.event({ action: 'lead' })"],
    ['+window.dataLayer = [];'],
    ["+ga('send', 'event')"],
    ["+fbq('track', 'Lead')"],
    ['+<script src="https://connect.facebook.net/en_US/fbevents.js"></script>'],
    ['+_paq.push(["trackEvent"])'],
    ['+<script src="https://www.clarity.ms/tag/1"></script>'],
    ['+<script src="https://static.hotjar.com/c/1.js"></script>'],
    ['+<script src="https://snap.licdn.com/li.js"></script>'],
    ['+<script src="https://analytics.tiktok.com/i18n/pixel"></script>'],
  ])('refuses %s in an existing page', (line) => {
    expect(allows(change([' <p>Hi</p>', line]))).toBe(false);
  });

  it('allows an ordinary edit beside tracking code that was there', () => {
    expect(
      allows(change([" gtag('config', 'G-1')", '-<title>A</title>', '+<title>B</title>'])),
    ).toBe(true);
  });

  it('allows moving or removing tracking code, but not adding to it', () => {
    const tag = "gtag('config', 'G-1')";
    expect(allows(change([`-${tag}`, `+  ${tag}`]))).toBe(true);
    expect(allows(change([`-${tag}`]))).toBe(true);
    expect(allows(change([`-${tag}`, `+${tag};gtag('event', 'x')`]))).toBe(false);
  });

  it('refuses swapping one tracking call for another', () => {
    const tag = "-gtag('config', 'G-1')";
    expect(allows(change([tag, "+fbq('track', 'Lead')"]))).toBe(false);
    expect(allows(change([tag, "+gtag('event', 'generate_lead')"]))).toBe(false);
    expect(allows(change([tag, "+gtag('config', 'G-1')", "+gtag('config', 'G-1')"]))).toBe(false);
  });

  it('allows an edit on the same line as a tag', () => {
    const page = (title: string): string =>
      `<title>${title}</title><script>gtag('config', 'G-1')</script>`;
    expect(allows(change([`-${page('A')}`, `+${page('B')}`]))).toBe(true);
  });

  it('allows a call that is only laid out differently', () => {
    expect(
      allows(change(["-gtag('config', 'G-1')", "+gtag(", "+  'config',", "+  'G-1')"])),
    ).toBe(true);
  });

  it('allows text about tracking', () => {
    expect(allows(change(['+<p>What is the dataLayer?</p>', '+<p>For clarity (see below) we use google-analytics.com.</p>']))).toBe(true);
  });

  it('refuses a new script that tracks', () => {
    const added = (path: string): string =>
      change(["+gtag('event', 'lead')"], path, 'new file mode 100644');
    expect(allows(added('js/track.js'))).toBe(false);
    expect(allows(added('js/track.mts'))).toBe(false);
    expect(allows(added('pages/new.astro'))).toBe(true);
    expect(allows(added('src/pages/new.js'))).toBe(true);
  });

  it('does not let a removal in one file pay for an addition in another', () => {
    const removed = change(["-gtag('a')"], 'a.html');
    const added = change(["+gtag('a')"], 'b.html');
    expect(allows(`${removed}\n${added}`)).toBe(false);
  });

  it('allows a new page that carries the tag of its siblings', () => {
    expect(
      allows(change(["+gtag('config', 'G-1')"], 'new.html', 'new file mode 100644')),
    ).toBe(true);
  });

  it('reads the change, not the file name', () => {
    expect(allows(change(['+<p>x</p>'], 'dataLayer/index.html'))).toBe(true);
    const renamed = change([' a', '+b'], 'dataLayer.html').replace(
      '--- a/dataLayer.html',
      '--- a/old.html',
    );
    expect(allows(renamed)).toBe(true);
  });
});
