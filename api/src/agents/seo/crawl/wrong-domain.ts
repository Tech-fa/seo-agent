import { BlockList, isIP } from 'node:net';
import type { AddressOwner, AddressPlace, FindingSeverity, PageFacts } from './types';

export type HostStatus = 'ok' | 'missing' | 'unknown';

/** Where the request for the home page ended. */
export type HomeAnswer = Pick<PageFacts, 'status' | 'finalUrl'>;

export interface SitemapEntry {
  url: string;
  sitemap: string;
}

/** Indexing depends on these, so the owner changes them and not the agent. */
const OWNER_PLACES = new Set<AddressPlace>(['canonical', 'sitemap', 'robots.txt']);
/** More hosts than this in the site's own organizations is a list of others. */
const MAX_BUSINESS_HOSTS = 5;
const MAX_ADDRESS_SHOWN = 100;

interface Sighting {
  place: AddressPlace;
  owner: AddressOwner;
  address: string;
  /** The page, sitemap or robots.txt that holds it. */
  on: string;
}

export interface HostGroup {
  host: string;
  hostname: string;
  problem: 'another host' | 'wrong www form' | 'http instead of https' | 'not public';
  /** The places where the site should name itself. Other places normally name other hosts. */
  own: Sighting[];
  sightings: Sighting[];
}

export interface DomainFinding {
  category: 'wrong-domain' | 'www-redirect';
  severity: FindingSeverity;
  url: string;
  evidence: Record<string, unknown>;
  detail: string;
  recommendation: boolean;
}

/** `www.example.com` for `example.com` and the other way round; none for an IP address. */
export function otherWwwForm(host: string): string | null {
  const hostname = host.replace(/:\d+$/, '');
  if (isIP(hostname) || !hostname.includes('.')) {
    return null;
  }
  return host.startsWith('www.') ? host.slice(4) : `www.${host}`;
}

/** Hosts as the owner may type them: a name, a name with a path or a full address. */
export function readAcceptedHosts(value: unknown): Set<string> {
  const hosts = (Array.isArray(value) ? value : []).flatMap((entry) => {
    const text = String(entry).trim();
    const address = /^[a-z]+:\/\//i.test(text) ? text : `https://${text}`;
    return URL.canParse(address) ? [hostOf(new URL(address))] : [];
  });
  return new Set(hosts);
}

function hostOf(url: URL): string {
  return url.host.replace(/\.(?=:|$)/, '');
}

const PRIVATE_ADDRESSES = new BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
] as const) {
  PRIVATE_ADDRESSES.addSubnet(network, prefix);
}
PRIVATE_ADDRESSES.addAddress('::1', 'ipv6');
PRIVATE_ADDRESSES.addSubnet('fc00::', 7, 'ipv6');
PRIVATE_ADDRESSES.addSubnet('fe80::', 10, 'ipv6');

/** A host only the developer's own computer or network can reach. */
export function isPrivateHost(hostname: string): boolean {
  const name = hostname.replace(/^\[|\]$/g, '');
  const family = isIP(name);
  return family === 0
    ? /(^|\.)(localhost|local|test)$/.test(name)
    : PRIVATE_ADDRESSES.check(name, family === 4 ? 'ipv4' : 'ipv6');
}

function isRelatedHost(a: string, b: string): boolean {
  return a.endsWith(`.${b}`) || b.endsWith(`.${a}`);
}

function parse(address: string, base: URL): URL | null {
  if (!URL.canParse(address, base)) {
    return null;
  }
  const url = new URL(address, base);
  return /^https?:$/.test(url.protocol) ? url : null;
}

/** The same domain, with or without `www`. */
export function isSameDomain(profile: URL, reached: URL): boolean {
  return (
    reached.hostname === profile.hostname || reached.hostname === otherWwwForm(profile.hostname)
  );
}

/**
 * The address the site should have. `reached` is where its home page leads, and
 * corrects a profile that differs in `www` or names `http` for an `https` site.
 */
export function findSiteOrigin(profile: URL, reached: URL): URL {
  const isHttps = profile.protocol === 'https:' || reached.protocol === 'https:';
  return new URL(`${isHttps ? 'https:' : 'http:'}//${reached.host}`);
}

/** Groups the addresses that are not on the site's own domain by host. */
export function groupForeignAddresses(params: {
  site: URL;
  home: HomeAnswer | null;
  pages: PageFacts[];
  sitemapEntries: SitemapEntry[];
  robotsSitemaps: string[];
  acceptedHosts: Set<string>;
}): HostGroup[] {
  const { site, acceptedHosts } = params;
  const siteHost = hostOf(site);
  const otherForm = otherWwwForm(siteHost);
  const isSitePrivate = isPrivateHost(site.hostname);
  const groups = new Map<string, HostGroup>();
  let namesItself = false;

  const problemOf = (url: URL, host: string): HostGroup['problem'] | null => {
    if (host === siteHost) {
      return url.protocol === 'http:' && site.protocol === 'https:' ? 'http instead of https' : null;
    }
    if (acceptedHosts.has(host)) {
      return null;
    }
    if (!isSitePrivate && isPrivateHost(url.hostname)) {
      return 'not public';
    }
    return host === otherForm ? 'wrong www form' : 'another host';
  };
  const add = (place: AddressPlace, address: string, on: string, owner: AddressOwner): void => {
    const url = parse(address, site);
    if (!url) {
      return;
    }
    const host = hostOf(url);
    namesItself ||= owner === 'business' && (host === siteHost || host === otherForm);
    const problem = problemOf(url, host);
    if (!problem) {
      return;
    }
    const hostname = url.hostname.replace(/\.$/, '');
    const group = groups.get(host) ?? { host, hostname, problem, own: [], sightings: [] };
    group.sightings.push({ place, owner, address: url.href, on });
    groups.set(host, group);
  };

  // A link such as /book can lead to someone else's page.
  const own = params.pages.filter((page) => {
    const host = hostOf(new URL(page.finalUrl));
    return page.status === 200 && (host === siteHost || host === otherForm);
  });
  // Two addresses can lead to one page.
  for (const page of new Map(own.map((entry) => [entry.finalUrl, entry])).values()) {
    if (page.canonical) {
      add('canonical', page.canonical, page.finalUrl, 'site');
    }
    for (const { place, url, owner } of page.addresses ?? []) {
      add(place, url, page.finalUrl, owner);
    }
  }
  params.robotsSitemaps.forEach((address) => {
    add('robots.txt', address, `${site.origin}/robots.txt`, 'site');
  });
  params.sitemapEntries.forEach(({ url, sitemap }) => add('sitemap', url, sitemap, 'site'));

  const ours = namesItself
    ? new Set<HostGroup>()
    : findOwnBusinesses([...groups.values()], siteHost, params.home?.finalUrl);
  for (const group of groups.values()) {
    group.own = group.sightings.filter(
      ({ owner }) =>
        group.problem !== 'another host' ||
        owner === 'site' ||
        (owner === 'business' && ours.has(group)),
    );
  }
  return [...groups.values()];
}

/** An organization on the home page or on several pages is the site's own. */
function findOwnBusinesses(
  groups: HostGroup[],
  siteHost: string,
  homeUrl: string | undefined,
): Set<HostGroup> {
  const found = groups.filter(({ host, sightings }) => {
    const on = new Set(sightings.filter((entry) => entry.owner === 'business').map((entry) => entry.on));
    return (
      !isRelatedHost(host, siteHost.replace(/^www\./, '')) &&
      (on.size > 1 || (homeUrl !== undefined && on.has(homeUrl)))
    );
  });
  return new Set(found.length <= MAX_BUSINESS_HOSTS ? found : []);
}

function shorten(address: string): string {
  return address.length > MAX_ADDRESS_SHOWN
    ? `${address.slice(0, MAX_ADDRESS_SHOWN)}…`
    : address;
}

function nextStep(places: AddressPlace[], problem: HostGroup['problem']): string {
  const forOwner = places.filter((place) => OWNER_PLACES.has(place));
  const forAgent = places.filter((place) => !OWNER_PLACES.has(place));
  const ifRight = {
    'another host': 'If the host is right, the owner can add it to acceptedHosts in the settings.',
    'wrong www form': 'If that form is the right one, the owner can correct the domain in the profile.',
    'http instead of https': '',
    'not public': '',
  }[problem];
  return [
    forOwner.length > 0 ? `The owner has to correct: ${forOwner.join(', ')}.` : '',
    forAgent.length > 0 ? `You may correct: ${forAgent.join(', ')}.` : '',
    ifRight,
  ]
    .filter(Boolean)
    .join(' ');
}

function summarize(group: HostGroup, count: number, site: URL, isMissing: boolean): string {
  const subject = count === 1 ? '1 address uses' : `${count} addresses use`;
  if (group.problem === 'not public') {
    return `${subject} ${group.host}, which only the developer's own computer or network can reach, and not ${site.origin}.`;
  }
  if (group.own.length === 0) {
    return `${subject} ${group.host}, a host that does not exist.`;
  }
  return `${subject} ${group.host} (${group.problem}) and not ${site.origin}.${isMissing ? ' That host does not exist.' : ''}`;
}

/** One finding per wrong host. */
export function wrongDomainFindings(
  site: URL,
  groups: HostGroup[],
  statusOf: (hostname: string) => HostStatus,
): DomainFinding[] {
  return groups.flatMap((group) => {
    const isPrivate = group.problem === 'not public';
    const status = statusOf(group.hostname);
    const isMissing = status === 'missing';
    // Images and other businesses are normally on other hosts, if those exist.
    const sightings = isMissing ? group.sightings : group.own;
    if (sightings.length === 0) {
      return [];
    }
    const places = [...new Set(sightings.map(({ place }) => place))];
    return [
      {
        category: 'wrong-domain' as const,
        severity: isMissing || isPrivate ? ('high' as const) : ('medium' as const),
        url: `${site.origin}/`,
        evidence: {
          summary: summarize(group, sightings.length, site, isMissing),
          // First, because a long answer to the agent is cut off at the end.
          next: nextStep(places, group.problem),
          host: group.host,
          problem: group.problem,
          ...(isPrivate
            ? {}
            : { resolves: { ok: 'yes', missing: 'no', unknown: 'not checked' }[status] }),
          count: sightings.length,
          places: places.map((place) => {
            const inPlace = sightings.filter((entry) => entry.place === place);
            return {
              place,
              count: inPlace.length,
              example: shorten(inPlace[0]!.address),
              on: shorten(inPlace[0]!.on),
            };
          }),
        },
        detail: group.host,
        recommendation: places.some((place) => OWNER_PLACES.has(place)),
      },
    ];
  });
}

function redirectFinding(
  profile: URL,
  reached: URL,
  severity: FindingSeverity,
  effect = '',
): DomainFinding {
  return {
    category: 'wrong-domain',
    severity,
    url: `${profile.origin}/`,
    evidence: {
      summary: `The profile says the site is at ${profile.host}, but its home page redirects to ${reached.host}.${effect}`,
      host: reached.host,
      next: 'Ask the owner which domain is right, then correct the domain in the profile.',
    },
    detail: 'profile',
    recommendation: true,
  };
}

/** The profile names the other `www` form of the host that the home page leads to. */
export function profileDomainFinding(
  profile: URL,
  home: HomeAnswer | null,
  acceptedHosts: Set<string>,
): DomainFinding[] {
  const reached = home?.status === 200 ? new URL(home.finalUrl) : null;
  if (!reached || reached.host === profile.host || acceptedHosts.has(hostOf(reached))) {
    return [];
  }
  return [redirectFinding(profile, reached, 'medium')];
}

/** The crawl stopped. Reported for an accepted host too, or the owner would think all is well. */
export function otherDomainFinding(profile: URL, reached: URL): DomainFinding {
  return redirectFinding(
    profile,
    reached,
    'high',
    ' That is another domain, so the crawl stopped and did not check the site.',
  );
}

/** `example.com` or `example.co.uk`, where visitors also try the `www` form. */
function isMainDomain(host: string): boolean {
  const bare = host.replace(/^www\./, '').replace(/:\d+$/, '');
  return (
    host.startsWith('www.') ||
    /^[^.]+\.[^.]+$/.test(bare) ||
    /^[^.]+\.(co|com|org|net|gov|gouv|ac|edu|on|qc|bc|ab|mb|sk|ns|nb|nl|pe)\.[a-z]{2}$/.test(bare)
  );
}

/** Checks that the other `www` form leads to the chosen one in a single step. */
export async function checkWwwRedirect(params: {
  site: URL;
  acceptedHosts: Set<string>;
  fetch: (url: string) => Promise<{ status: number; redirectChain: string[] }>;
  statusOf: (hostname: string) => Promise<HostStatus>;
}): Promise<DomainFinding[]> {
  const { site } = params;
  const other = otherWwwForm(site.host);
  if (!other || params.acceptedHosts.has(other)) {
    return [];
  }
  const start = `${site.protocol}//${other}/`;
  const report = (
    severity: FindingSeverity,
    problem: string,
    chain?: string[],
  ): DomainFinding[] => [
    {
      category: 'www-redirect',
      severity,
      url: `${site.origin}/`,
      evidence: {
        summary: `${start} should redirect to ${site.origin}/ in one step, but ${problem}.`,
        ...(chain ? { chain: chain.slice(0, 5).map(shorten) } : {}),
        next: 'The owner has to correct this at the domain or hosting provider.',
      },
      detail: other,
      recommendation: true,
    },
  ];

  if ((await params.statusOf(new URL(start).hostname)) === 'missing') {
    return isMainDomain(site.host) ? report('low', 'that host does not exist') : [];
  }
  let response: { status: number; redirectChain: string[] };
  try {
    response = await params.fetch(start);
  } catch {
    return isMainDomain(site.host) ? report('medium', 'it, or the address it leads to, does not answer') : [];
  }
  const chain = response.redirectChain;
  const first = chain[1];
  if (first === undefined) {
    // Some DNS answers for every subdomain, and then nothing is there.
    if (response.status >= 400 && !isMainDomain(site.host)) {
      return [];
    }
    return report('medium', `it answers itself with status ${response.status}`);
  }
  const isSite = (address: string): boolean => {
    const { origin, host, protocol } = new URL(address);
    return origin === site.origin || (host === site.host && protocol === 'https:');
  };
  if (isSite(first)) {
    return [];
  }
  const step = chain.findIndex(isSite);
  return step > 0
    ? report('low', `it takes ${step} steps`, chain)
    : report('medium', `it leads to ${shorten(chain[chain.length - 1]!)}`, chain);
}
