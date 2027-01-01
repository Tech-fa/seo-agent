import type {
  PackGuardContext,
  PackProposedClaim,
  PackReviewedClaim,
} from '../../../core/sdk';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pageRankKey } from '../onpage/evidence';
import { reviewPageClaims } from './claims';
import { readPageBlocks } from './page-blocks';
import { hasUncheckedText, isPageFile, toPageHtml } from './page-files';
import type { ProofSnapshot, SitePageSource } from './proof';
import {
  isNewPageChangeKind,
  newPageSourcePath,
  readProfile,
  targetPagePath,
} from './quality-gate';
import { mentionsAll, topicCoreTokens } from './topic';

export const SEO_NEWPAGE_PROOF_RULE_ID = 'newpage-missing-proof' as const;

/** Pages every site needs and that sell nothing, so there is no topic to prove. */
const UTILITY_PAGE =
  /(?:^|\/)(?:404|50[0-9]|not-?found|error|offline|privacy(?:-policy)?|terms(?:-[\w-]+)?|cookies?(?:-policy)?|accessibility|legal|thank-?(?:you|s))(?:\/index)?\.\w+$/i;

interface ChangedFile {
  path: string;
  source: string;
  added: boolean;
}

function readSource(ctx: PackGuardContext, path: string): string | null {
  try {
    return readFileSync(join(ctx.workspacePath, path), 'utf8');
  } catch {
    return null;
  }
}

function changedFiles(ctx: PackGuardContext): ChangedFile[] {
  const unchanged = (ctx.guardSupplement?.unchangedPaths ?? []) as string[];
  return (ctx.entries ?? []).flatMap((entry) => {
    const source =
      entry.change === 'deleted' || unchanged.includes(entry.path)
        ? null
        : readSource(ctx, entry.path);
    return source === null
      ? []
      : [{ path: entry.path, source, added: entry.change === 'added' }];
  });
}

/**
 * Files of the pages this change adds. The label the agent gives its change does
 * not matter: a new page called `pageChange` is still a new page.
 */
function newPageFiles(ctx: PackGuardContext): ChangedFile[] {
  const profile = readProfile(ctx);
  const files = changedFiles(ctx);
  const added = files.filter(
    (file) => file.added && isPageFile(file.path, file.source, profile),
  );
  const pagePath = targetPagePath(ctx);
  if (added.length > 0 || !profile || !pagePath || !hasNewPageLabel(ctx)) {
    return added;
  }
  const main = newPageSourcePath(ctx, profile, pagePath);
  return files.filter((file) => file.path === main);
}

function hasNewPageLabel(ctx: PackGuardContext): boolean {
  return isNewPageChangeKind(
    String(ctx.guardSupplement?.proposeChangeKind ?? ''),
  );
}

/** An approved draft is applied outside a pass; it was checked when it was proposed. */
function isProposedInPass(ctx: PackGuardContext): boolean {
  return ctx.guardSupplement?.runId !== undefined;
}

/** What the page says it is about: its title, H1 and address, not a mention in its text. */
function pageSubject(ctx: PackGuardContext, file: ChangedFile): string {
  const pages = readProfile(ctx)?.pages ?? [];
  const html = toPageHtml(file.path, file.source);
  const page = html === null ? null : readPageBlocks(html);
  return [
    page?.title ?? '',
    page?.h1 ?? '',
    file.path,
    ...pages
      .filter((row) => row.sourceFiles.includes(file.path))
      .map((row) => row.path),
  ].join(' ');
}

/** Addresses the change names that no page of the site has yet. */
function newTargetPaths(ctx: PackGuardContext): string[] {
  const known = new Set((readProfile(ctx)?.pages ?? []).map((page) => page.path));
  const targets = ctx.guardSupplement?.proposeTargets;
  return (Array.isArray(targets) ? targets : [])
    .map((target) => pageRankKey(String(target)))
    .filter((path) => !known.has(path));
}

/** Proof collected in this run for the topic of each new page. */
function proofPerPage(
  ctx: PackGuardContext,
  files: ChangedFile[],
): ProofSnapshot[][] {
  const raw = ctx.guardSupplement?.newPageProof;
  const snapshots = Array.isArray(raw) ? (raw as ProofSnapshot[]) : [];
  const targets = files.length === 1 ? newTargetPaths(ctx) : [];
  return files.map((file) => {
    const subject = [pageSubject(ctx, file), ...targets].join(' ');
    return snapshots.filter((snapshot) => {
      const core = topicCoreTokens(snapshot.queries);
      // Without words of its own, a topic would match every page.
      return core.length > 0 && mentionsAll(subject, core);
    });
  });
}

function addsNewPage(ctx: PackGuardContext): boolean {
  return (
    isProposedInPass(ctx) && (hasNewPageLabel(ctx) || newPageFiles(ctx).length > 0)
  );
}

/** False when a new page is proposed without enough proof for each topic it names. */
export function checkNewPageProofGate(ctx: PackGuardContext): boolean {
  if (!addsNewPage(ctx)) {
    return true;
  }
  const files = newPageFiles(ctx);
  // The owner still sees these pages; only the proof is not needed.
  const needProof = hasNewPageLabel(ctx)
    ? files
    : files.filter((file) => !UTILITY_PAGE.test(file.path));
  if (needProof.length === 0) {
    return !hasNewPageLabel(ctx);
  }
  const perPage = proofPerPage(ctx, needProof);
  return perPage.every(
    (snapshots) =>
      snapshots.length > 0 && snapshots.every((snapshot) => snapshot.enough),
  );
}

function previousSources(ctx: PackGuardContext): Record<string, string> {
  return (ctx.guardSupplement?.previousSources ?? {}) as Record<string, string>;
}

/**
 * The profile pages as they were before this change. Only files in git count: an
 * ignored file is no source, and it does not show up as a change.
 */
function sitePagesBefore(ctx: PackGuardContext): SitePageSource[] {
  const before = previousSources(ctx);
  const changed = new Set(
    (ctx.entries ?? []).flatMap((entry) => [entry.path, entry.previousPath]),
  );
  const inGit = new Set((ctx.guardSupplement?.trackedPaths ?? []) as string[]);
  const committed = (file: string): string | null | undefined => {
    if (changed.has(file)) {
      return before[file];
    }
    return inGit.has(file) ? readSource(ctx, file) : null;
  };
  return (readProfile(ctx)?.pages ?? []).flatMap((page) =>
    page.sourceFiles.flatMap((file) => {
      const source = committed(file);
      const html = source == null ? null : toPageHtml(file, source);
      return html === null ? [] : [{ path: page.path, source: html }];
    }),
  );
}

export function reviewNewPageClaims(
  ctx: PackGuardContext,
): PackReviewedClaim[] | null {
  if (!addsNewPage(ctx)) {
    return null;
  }
  const before = previousSources(ctx);
  const files = changedFiles(ctx);
  return reviewPageClaims({
    proposed: (ctx.guardSupplement?.proposeClaims ?? []) as PackProposedClaim[],
    proof: proofPerPage(ctx, newPageFiles(ctx)).flatMap((snapshots) =>
      snapshots.flatMap((snapshot) => snapshot.items),
    ),
    changedPages: files.flatMap((file) => {
      const html = toPageHtml(file.path, file.source);
      if (html === null) {
        return [];
      }
      const previous = before[file.path];
      const previousHtml =
        previous === undefined ? null : toPageHtml(file.path, previous);
      return [{ html, ...(previousHtml === null ? {} : { previousHtml }) }];
    }),
    uncheckedFiles: files
      .filter((file) => hasUncheckedText(file.path, file.source))
      .map((file) => file.path),
    sitePages: sitePagesBefore(ctx),
  });
}
