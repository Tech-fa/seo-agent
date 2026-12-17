import { apexHost, hostFromDomainValue } from '../search-console/property-match';
import type { Ga4PropertyCandidate } from './types';

export interface AccountSummaryInput {
  account: string;
  displayName: string;
  property: string;
  propertyDisplayName: string;
  webStreamDefaultUri?: string;
}

function hostFromStreamUri(uri: string): string | null {
  try {
    const withScheme = uri.includes('://') ? uri : `https://${uri}`;
    return new URL(withScheme).hostname.toLowerCase();
  } catch {
    return null;
  }
}

export function rankGa4Properties(
  domainValue: string,
  summaries: AccountSummaryInput[],
): Ga4PropertyCandidate[] {
  const siteHost = hostFromDomainValue(domainValue);
  const apex = apexHost(siteHost);

  const scored = summaries.map((row) => {
    const streamHost = row.webStreamDefaultUri
      ? hostFromStreamUri(row.webStreamDefaultUri)
      : null;
    let matchScore = 0;
    if (streamHost) {
      if (streamHost === siteHost) {
        matchScore = 100;
      } else if (apexHost(streamHost) === apex) {
        matchScore = 90;
      } else if (streamHost === apex || siteHost === apex) {
        matchScore = 80;
      }
    }
    return {
      property: row.property,
      displayName: row.propertyDisplayName,
      account: row.account,
      matchScore,
    };
  });

  return scored.sort((a, b) => b.matchScore - a.matchScore);
}

export function suggestGa4Property(
  domainValue: string,
  summaries: AccountSummaryInput[],
): string | null {
  const ranked = rankGa4Properties(domainValue, summaries);
  const best = ranked[0];
  if (!best || best.matchScore === 0) {
    return null;
  }
  return best.property;
}