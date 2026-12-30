import { join } from 'node:path';
import { tmpdir } from 'node:os';
import type { PackToolContext, PackToolDefinition } from '../../../core/sdk';
import { getPullState } from '../search-console/rankings-store';
import { diffLatestLinkSnapshots } from './links-diff';
import { recordQualifiedDirectory } from './directory-qualify';
import { recordUnlinkedMention } from './mentions-find';
import { requestDirectorySubmissionApproval } from './directory-submit';
import type { DirectorySubmissionDraft } from './types';
import { requestSeoOutreachApproval } from './outreach-draft';
import { runLinksSnapshot } from './links-snapshot';
import {
  SEO_DIRECTORY_SUBMISSION_ACTION,
  SEO_OUTREACH_ACTION,
} from './types';

function instanceKindId(ctx: PackToolContext): string {
  const instance = ctx.store.get('instances', ctx.instanceId);
  return String(instance?.kindId ?? 'seo');
}

function namespacedAction(ctx: PackToolContext, localId: string): string {
  return `${instanceKindId(ctx)}.${localId}`;
}

async function resolveSearchConsoleProperty(
  ctx: PackToolContext,
): Promise<string> {
  const instance = ctx.store.get('instances', ctx.instanceId);
  const settings = instance?.settings as
    | { searchConsoleProperty?: string }
    | undefined;
  if (settings?.searchConsoleProperty) {
    return settings.searchConsoleProperty;
  }
  const state = getPullState(ctx.store, ctx.instanceId);
  if (state.property) {
    return state.property;
  }
  throw new Error('Search Console property is not set for this instance');
}

export const authorityTools: PackToolDefinition[] = [
  {
    name: 'links_snapshot',
    description:
      'Export the Search Console Links report through Chrome and store referring domains in seo_links.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        exportText: {
          type: 'string',
          description:
            'Optional raw export text for tests; when omitted the browser downloads the report.',
        },
      },
    },
    handler: async (ctx, input) => {
      const propertyUrl = await resolveSearchConsoleProperty(ctx);
      const destPath = join(
        tmpdir(),
        `seo-links-${ctx.instanceId}-${Date.now()}.csv`,
      );
      return runLinksSnapshot({
        store: ctx.store,
        workspaceId: ctx.workspaceId,
        instanceId: ctx.instanceId,
        propertyUrl,
        destPath,
        browser: ctx.services?.browser,
        exportText:
          typeof input.exportText === 'string' ? input.exportText : undefined,
      });
    },
  },
  {
    name: 'links_diff',
    description:
      'Diff the latest seo_links snapshots and list new and lost referring domains.',
    readOnly: true,
    shareable: true,
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        compareToSnapshotId: { type: 'string' },
        currentSnapshotId: { type: 'string' },
      },
    },
    handler: async (ctx, input) =>
      diffLatestLinkSnapshots(ctx.store, ctx.instanceId, {
        compareToId:
          typeof input.compareToSnapshotId === 'string'
            ? input.compareToSnapshotId
            : undefined,
        currentId:
          typeof input.currentSnapshotId === 'string'
            ? input.currentSnapshotId
            : undefined,
      }),
  },
  {
    name: 'directory_qualify',
    description:
      'Record an editorial directory candidate with relevance and editorial-review evidence.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        url: { type: 'string' },
        name: { type: 'string' },
        relevanceEvidence: { type: 'string' },
        editorialReviewEvidence: { type: 'string' },
        offersPaidDofollow: { type: 'boolean' },
        isLinkExchange: { type: 'boolean' },
        isArticleDirectory: { type: 'boolean' },
        isGenericLinkDirectory: { type: 'boolean' },
      },
      required: ['url', 'relevanceEvidence', 'editorialReviewEvidence'],
    },
    handler: async (ctx, input) =>
      recordQualifiedDirectory({
        store: ctx.store,
        instanceId: ctx.instanceId,
        workspaceId: ctx.workspaceId,
        candidate: {
          url: String(input.url),
          name: typeof input.name === 'string' ? input.name : undefined,
          relevanceEvidence: String(input.relevanceEvidence),
          editorialReviewEvidence: String(input.editorialReviewEvidence),
          offersPaidDofollow: input.offersPaidDofollow === true,
          isLinkExchange: input.isLinkExchange === true,
          isArticleDirectory: input.isArticleDirectory === true,
          isGenericLinkDirectory: input.isGenericLinkDirectory === true,
        },
      }),
  },
  {
    name: 'mentions_find',
    description:
      'Record a page that names the brand without linking, with a contact, from allowed sources.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        pageUrl: { type: 'string' },
        source: {
          type: 'string',
          enum: ['referring_domain', 'press', 'partner'],
        },
        brandMentioned: { type: 'boolean' },
        hasLinkToSite: { type: 'boolean' },
        contactEmail: { type: 'string' },
        contactUrl: { type: 'string' },
        foundFromUrl: { type: 'string' },
      },
      required: [
        'pageUrl',
        'source',
        'brandMentioned',
        'hasLinkToSite',
        'foundFromUrl',
      ],
    },
    handler: async (ctx, input) =>
      recordUnlinkedMention({
        store: ctx.store,
        instanceId: ctx.instanceId,
        workspaceId: ctx.workspaceId,
        mention: {
          pageUrl: String(input.pageUrl),
          source: input.source as 'referring_domain' | 'press' | 'partner',
          brandMentioned: input.brandMentioned === true,
          hasLinkToSite: input.hasLinkToSite === true,
          contactEmail:
            typeof input.contactEmail === 'string'
              ? input.contactEmail
              : undefined,
          contactUrl:
            typeof input.contactUrl === 'string' ? input.contactUrl : undefined,
          foundFromUrl: String(input.foundFromUrl),
        },
      }),
  },
  {
    name: 'outreach_draft',
    description:
      'Queue an outreach email for approval (seo.outreach action type, contact ledger on send).',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        to: { type: 'string' },
        subject: { type: 'string' },
        body: { type: 'string' },
        contactKind: { type: 'string', enum: ['first', 'follow_up'] },
        summary: { type: 'string' },
      },
      required: ['to', 'subject', 'body', 'contactKind'],
    },
    handler: async (ctx, input) =>
      requestSeoOutreachApproval({
        store: ctx.store,
        events: ctx.events,
        workspaceId: ctx.workspaceId,
        instanceId: ctx.instanceId,
        kindId: instanceKindId(ctx),
        namespacedOutreachAction: namespacedAction(ctx, SEO_OUTREACH_ACTION),
        draft: {
          to: String(input.to),
          subject: String(input.subject),
          body: String(input.body),
          contactKind:
            String(input.contactKind) === 'follow_up' ? 'follow_up' : 'first',
          summary:
            typeof input.summary === 'string' ? input.summary : undefined,
        },
      }),
  },
  {
    name: 'directory_submit_draft',
    description:
      'Create a directory submission approval with a Chrome form plan (stops at login or captcha).',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        directoryUrl: { type: 'string' },
        directoryId: { type: 'string' },
        summary: { type: 'string' },
        submitSelector: { type: 'string' },
        fields: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              selector: { type: 'string' },
              value: { type: 'string' },
              kind: { type: 'string', enum: ['text', 'textarea', 'select'] },
            },
            required: ['selector', 'value', 'kind'],
          },
        },
      },
      required: ['directoryUrl', 'summary', 'submitSelector', 'fields'],
    },
    handler: async (ctx, input) => {
      const draft: DirectorySubmissionDraft = {
        directoryUrl: String(input.directoryUrl),
        directoryId:
          typeof input.directoryId === 'string' ? input.directoryId : undefined,
        summary: String(input.summary),
        submitSelector: String(input.submitSelector),
        fields: Array.isArray(input.fields)
          ? (input.fields as DirectorySubmissionDraft['fields'])
          : [],
      };
      return requestDirectorySubmissionApproval({
        store: ctx.store,
        events: ctx.events,
        workspaceId: ctx.workspaceId,
        instanceId: ctx.instanceId,
        kindId: instanceKindId(ctx),
        namespacedActionType: namespacedAction(
          ctx,
          SEO_DIRECTORY_SUBMISSION_ACTION,
        ),
        draft,
      });
    },
  },
];