import { isPathAllowed, isUrlAllowed, parseRobotsTxt, readRobotsFile, rulesFor } from './robots';

const rules = (disallows: string[], allows: string[] = []) => ({ disallows, allows });

describe('robots.txt', () => {
  it('takes the group that names the crawler, whatever its version, case or place', () => {
    const text = [
      '\uFEFFuser-agent: *',
      'Disallow: /all # for everyone',
      'USER-AGENT: GPTBot/1.2',
      'disallow: /gpt',
      'Sitemap: https://x.example/a.xml',
    ].join('\r\n');
    expect(parseRobotsTxt(text, 'gptbot')).toEqual({ ...rules(['/gpt']), sitemaps: ['https://x.example/a.xml'] });
    expect(parseRobotsTxt(text, 'Other/1.0')).toMatchObject(rules(['/all']));
    expect(rulesFor(readRobotsFile(text), 'Other')).toBeNull();
    expect(parseRobotsTxt('', 'Other')).toEqual({ ...rules([]), sitemaps: [] });
  });

  it('obeys rules for its own crawler, which has a version in its name', () => {
    const text = 'User-agent: AgentPlatform-SEO-Crawler\nDisallow: /no';
    expect(parseRobotsTxt(text, 'AgentPlatform-SEO-Crawler/1.0').disallows).toEqual(['/no']);
  });

  it('does not take a longer name for a shorter one', () => {
    const file = readRobotsFile('User-agent: Applebot-Extended\nDisallow: /');
    expect(rulesFor(file, 'Applebot')).toBeNull();
    expect(rulesFor(file, 'Applebot-Extended')).toEqual(rules(['/']));
  });

  it('shares one group between crawlers, and puts groups for one crawler together', () => {
    const file = readRobotsFile(
      'User-agent: a\nSitemap: s\nUser-agent: b\nDisallow: /1\nUser-agent: c\nDisallow: /2\nUser-agent: a\nDisallow: /3\nAllow: /4\nUser-agent: 360Spider\nUser-agent: d\nUser-agent: e\nDisallow: /5',
    );
    expect(rulesFor(file, 'a')).toEqual(rules(['/1', '/3'], ['/4']));
    expect(rulesFor(file, 'b')).toEqual(rules(['/1']));
    expect(rulesFor(file, 'd')).toEqual(rules(['/5']));
    expect(rulesFor(file, 'e')).toEqual(rules(['/5']));
    expect(rulesFor(file, '*')).toBeNull();
  });

  it('ends a group at an empty rule', () => {
    const file = readRobotsFile('User-agent: a\nDisallow:\nUser-agent: b\nDisallow: /');
    expect(rulesFor(file, 'a')).toEqual(rules([]));
    expect(rulesFor(file, 'b')).toEqual(rules(['/']));
  });

  it('skips lines it does not know, and rules before any crawler', () => {
    const file = readRobotsFile('<html>\nDisallow: /x\nUser-agent: a\nCrawl-delay: 5\nDisallow: /y');
    expect(file.groups).toEqual([{ agents: ['a'], ...rules(['/y']) }]);
  });

  it.each([
    ['/fish', '/fish/salmon', true],
    ['/fish', '/Fish', false],
    ['/fish', '/a/fish', false],
    ['/fish*', '/fishheads', true],
    ['/*.php', '/folder/any.php?x', true],
    ['/*.php', '/', false],
    ['/*.php$', '/a.php', true],
    ['/*.php$', '/a.php?x', false],
    ['/*.php$', '/a.php/b.php', true],
    ['/fish*.php', '/fishheads/cat.php', true],
    ['/fish*.php', '/cat.php', false],
    ['/a*b*c', '/a-c-b', false],
    ['/$', '/', true],
    ['/$', '/a', false],
    ['/ab*b$', '/ab', false],
    ['*/x', '/a/x', true],
    ['/café', '/caf%C3%A9/menu', true],
    ['/a.b', '/aXb', false],
    ['/x/日本', '/x/%E6%97%A5%E6%9C%AC', true],
    ['/caf%c3%a9', '/caf%C3%A9', true],
    ['/~joe', '/%7Ejoe', true],
    ['/%7ejoe', '/~joe', true],
    ['/a%2Fb', '/a/b', false],
    ['/a*', '/a', true],
    ['/a*$', '/abc', true],
    ['/abc', '/ab', false],
    ['/ab$', '/abc', false],
  ])('%s on %s: %s', (rule, path, isMatch) => {
    expect(isPathAllowed(rulesFor(readRobotsFile(`User-agent: a\nDisallow: ${rule}`), 'a')!, path)).toBe(!isMatch);
  });

  it('lets the longest rule win, and allow win a tie', () => {
    expect(isPathAllowed(rules(['/'], ['/p']), '/page')).toBe(true);
    expect(isPathAllowed(rules(['/page'], ['/p']), '/page')).toBe(false);
    expect(isPathAllowed(rules(['/page'], ['/page']), '/page')).toBe(true);
    expect(isPathAllowed(rules(['/page', '/'], ['/pa']), '/page')).toBe(false);
    expect(isPathAllowed(rules([]), '/')).toBe(true);
  });

  it('compares the length of rules in one spelling', () => {
    const file = readRobotsFile('User-agent: a\nAllow: /é\nDisallow: /%C3%A');
    expect(isPathAllowed(rulesFor(file, 'a')!, '/%C3%A9')).toBe(true);
  });

  it('reads the first 500 KiB, however many rules there are', () => {
    const file = readRobotsFile(`User-agent: a\nDisallow: /x\n${'Allow: /\n'.repeat(200_000)}Disallow: /y`);
    const found = rulesFor(file, 'a')!;
    expect(isPathAllowed(found, '/x')).toBe(false);
    expect(isPathAllowed(found, '/y')).toBe(true);
    expect(found.allows.length).toBeLessThan(60_000);
  });

  it('looks at the query too', () => {
    expect(isUrlAllowed(rules(['/*?s=']), new URL('https://x.example/find?s=a'))).toBe(false);
  });

  it('is quick for a rule with many stars', () => {
    const start = Date.now();
    expect(isPathAllowed(rules([`/${'*a'.repeat(200)}b$`]), `/${'a'.repeat(5000)}`)).toBe(true);
    expect(Date.now() - start).toBeLessThan(200);
  });
});
