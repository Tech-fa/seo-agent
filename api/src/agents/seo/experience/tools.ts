import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import type { PackToolDefinition, PackToolContext } from '../../../core/sdk';
import { selectImportantUrls } from './important-urls';
import { createPsiClient } from './psi-client';
import { runPsiForUrls } from './run-psi';

function readDomain(ctx: PackToolContext): string {
  const domain = ctx.profile?.domain?.value;
  if (!domain || typeof domain !== 'string') {
    throw new Error('profile_domain_missing');
  }
  return domain;
}

export const experienceTools: PackToolDefinition[] = [
  {
    name: 'psi.run',
    description:
      'Run PageSpeed Insights (mobile and desktop) and mobile rendering checks for important URLs.',
    inputSchema: {
      type: 'object',
      properties: {
        includeMobileCheck: { type: 'boolean', default: true },
      },
      additionalProperties: false,
    },
    handler: async (ctx, input) => {
      if (!ctx.connections) {
        throw new Error('connections_unavailable');
      }
      const domain = readDomain(ctx);
      const urls = selectImportantUrls(ctx.store, ctx.instanceId, domain);
      const client = createPsiClient(ctx.connections);
      const includeMobile =
        input?.includeMobileCheck !== false && Boolean(ctx.services?.browser);
      const mobileScreenshotDir = includeMobile
        ? join(tmpdir(), 'seo-mobile', ctx.instanceId)
        : undefined;
      if (mobileScreenshotDir) {
        mkdirSync(mobileScreenshotDir, { recursive: true });
      }
      const result = await runPsiForUrls({
        store: ctx.store,
        workspaceId: ctx.workspaceId,
        instanceId: ctx.instanceId,
        urls,
        client,
        browser: includeMobile ? ctx.services?.browser : undefined,
        mobileScreenshotDir,
      });
      return result;
    },
  },
];