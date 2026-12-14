import { join } from 'node:path';
import { resolveAppHome } from '../../config/app.config';
import type { IAgentsService } from '../agents/agents.service.interface';
import type { IInstancesService } from '../instances/instances.service.interface';
import type { RegisteredTool } from '../tools/tool.types';
import type { IBrowserService } from './browser.service.interface';
import { BrowserBlockedUrlError, BrowserSensitiveFieldError } from './browser.errors';
import { isSensitiveInputDescriptor } from './sensitive-fields';
import { isUrlBlockedForPack } from './url-patterns';

export function createBrowserTools(deps: {
  browser: IBrowserService;
  agents: IAgentsService;
  instances: IInstancesService;
}): RegisteredTool[] {
  const runDir = (runId: string): string =>
    join(resolveAppHome(), 'runs', runId);

  const assertUrlAllowed = (kindId: string, url: string): void => {
    const pack = deps.agents.getRegistered(kindId);
    const patterns = pack?.manifest.blockedUrlPatterns;
    if (isUrlBlockedForPack(url, patterns)) {
      throw new BrowserBlockedUrlError(url);
    }
  };

  const handleWall = (
    instanceId: string,
    result:
      | { stopped: true; status: 'login_required' | 'captcha'; url: string }
      | { ok: true },
  ): unknown => {
    if ('stopped' in result && result.stopped) {
      const reason = result.status === 'captcha' ? 'captcha' : 'login';
      deps.instances.transitionState(instanceId, {
        status: 'waiting',
        reason,
        detail: result.url,
      });
      return { status: result.status, url: result.url };
    }
    return result;
  };

  return [
    {
      name: 'browser.open',
      description: 'Open a URL in the workspace Chrome profile.',
      readOnly: false,
      inputSchema: {
        type: 'object',
        properties: { url: { type: 'string' } },
        required: ['url'],
      },
      handler: async (ctx, input) => {
        const url = String(input.url);
        assertUrlAllowed(ctx.instance.kindId, url);
        const result = await deps.browser.open(
          ctx.workspaceId,
          url,
          ctx.instance.id,
        );
        return handleWall(ctx.instance.id, result);
      },
    },
    {
      name: 'browser.read',
      description:
        'Read the current page title, text, links, and form field summary.',
      readOnly: true,
      inputSchema: {
        type: 'object',
        properties: {},
        additionalProperties: false,
      },
      handler: async (ctx) => {
        const snap = await deps.browser.read(ctx.workspaceId);
        return {
          url: snap.url,
          title: snap.title,
          text: snap.text,
          links: snap.links,
          forms: snap.forms,
        };
      },
    },
    {
      name: 'browser.screenshot',
      description: 'Save a PNG screenshot of the current page.',
      readOnly: false,
      inputSchema: {
        type: 'object',
        properties: { filename: { type: 'string' } },
      },
      handler: async (ctx, input) => {
        const runId = ctx.run?.id ?? 'no-run';
        const filename =
          typeof input.filename === 'string' && input.filename.length > 0
            ? input.filename.replace(/[^a-zA-Z0-9._-]/g, '_')
            : 'screenshot.png';
        const path = join(runDir(runId), filename);
        return deps.browser.screenshot(ctx.workspaceId, path);
      },
    },
    {
      name: 'browser.click',
      description: 'Click an element by CSS selector.',
      readOnly: false,
      inputSchema: {
        type: 'object',
        properties: { selector: { type: 'string' } },
        required: ['selector'],
      },
      handler: async (ctx, input) => {
        const result = await deps.browser.click(
          ctx.workspaceId,
          String(input.selector),
        );
        return handleWall(ctx.instance.id, result);
      },
    },
    {
      name: 'browser.type',
      description:
        'Type into a field by CSS selector (never password or one-time-code fields).',
      readOnly: false,
      inputSchema: {
        type: 'object',
        properties: {
          selector: { type: 'string' },
          text: { type: 'string' },
        },
        required: ['selector', 'text'],
      },
      handler: async (ctx, input) => {
        const selector = String(input.selector);
        const desc = await deps.browser.describeInput(
          ctx.workspaceId,
          selector,
        );
        if (desc && isSensitiveInputDescriptor(desc)) {
          throw new BrowserSensitiveFieldError();
        }
        return deps.browser.type(ctx.workspaceId, selector, String(input.text));
      },
    },
    {
      name: 'browser.waitFor',
      description: 'Wait until a CSS selector appears.',
      readOnly: true,
      inputSchema: {
        type: 'object',
        properties: {
          selector: { type: 'string' },
          timeoutMs: { type: 'number' },
        },
        required: ['selector'],
      },
      handler: async (ctx, input) => {
        const timeoutMs =
          typeof input.timeoutMs === 'number' ? input.timeoutMs : 30_000;
        return deps.browser.waitFor(
          ctx.workspaceId,
          String(input.selector),
          timeoutMs,
        );
      },
    },
    {
      name: 'browser.download',
      description:
        'Click a download control; file lands in the current run folder.',
      readOnly: false,
      inputSchema: {
        type: 'object',
        properties: {
          selector: { type: 'string' },
          filename: { type: 'string' },
        },
        required: ['selector', 'filename'],
      },
      handler: async (ctx, input) => {
        const runId = ctx.run?.id ?? 'no-run';
        const filename = String(input.filename).replace(
          /[^a-zA-Z0-9._-]/g,
          '_',
        );
        const path = join(runDir(runId), filename);
        return deps.browser.download(
          ctx.workspaceId,
          String(input.selector),
          path,
        );
      },
    },
  ];
}