import type { IStoreService } from '../../../core/sdk';
import {
  type DirectoryCandidateInput,
  type DirectoryRefusalRule,
  SEO_DIRECTORIES_COLLECTION,
} from './types';

export type QualifyDirectoryResult =
  | {
      ok: true;
      directoryId: string;
    }
  | {
      ok: false;
      rule: DirectoryRefusalRule;
      message: string;
    };

export function evaluateDirectoryCandidate(
  input: DirectoryCandidateInput,
): QualifyDirectoryResult {
  if (input.offersPaidDofollow) {
    return {
      ok: false,
      rule: 'paid_dofollow',
      message: 'Refused: paid dofollow placements are not allowed',
    };
  }
  if (input.isLinkExchange) {
    return {
      ok: false,
      rule: 'link_exchange',
      message: 'Refused: link exchanges are not allowed',
    };
  }
  if (input.isArticleDirectory) {
    return {
      ok: false,
      rule: 'article_directory',
      message: 'Refused: article directories are not allowed',
    };
  }
  if (input.isGenericLinkDirectory) {
    return {
      ok: false,
      rule: 'generic_link_directory',
      message: 'Refused: generic link directories are not allowed',
    };
  }
  if (input.relevanceEvidence.trim().length < 20) {
    return {
      ok: false,
      rule: 'missing_relevance_evidence',
      message: 'Relevance evidence must explain why this directory fits the site',
    };
  }
  if (input.editorialReviewEvidence.trim().length < 20) {
    return {
      ok: false,
      rule: 'missing_editorial_evidence',
      message: 'Editorial-review evidence is required (human review, guidelines, or similar)',
    };
  }
  return { ok: true, directoryId: '' };
}

export function recordQualifiedDirectory(input: {
  store: IStoreService;
  instanceId: string;
  workspaceId: string;
  candidate: DirectoryCandidateInput;
}): QualifyDirectoryResult {
  const verdict = evaluateDirectoryCandidate(input.candidate);
  if (!verdict.ok) {
    return verdict;
  }
  const doc = input.store.put(SEO_DIRECTORIES_COLLECTION, {
    instanceId: input.instanceId,
    workspaceId: input.workspaceId,
    url: input.candidate.url,
    name: input.candidate.name ?? null,
    relevanceEvidence: input.candidate.relevanceEvidence,
    editorialReviewEvidence: input.candidate.editorialReviewEvidence,
    status: 'qualified',
    qualifiedAt: new Date().toISOString(),
  });
  return { ok: true, directoryId: String(doc.id) };
}