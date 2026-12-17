import { createServer, type Server } from 'node:http';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BrowserService } from '../src/core/browser/browser.service';
import { runMobileCheck } from '../src/agents/seo/experience/mobile-check';

const describeChrome =
  process.env.CI || process.env.RUN_BROWSER_INT_TESTS !== '1'
    ? describe.skip
    : describe;

async function startOverflowFixture(): Promise<{
  url: string;
  close: () => void;
}> {
  const html = `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>overflow</title>
<style>body{margin:0}.wide{width:800px;background:#ccc;height:100px}</style>
</head><body><div class="wide">wider than mobile viewport</div></body></html>`;
  const server: Server = createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(html);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  return {
    url: `http://127.0.0.1:${port}/`,
    close: () => server.close(),
  };
}

describeChrome('mobile check integration (AC-2)', () => {
  it('raises overflow finding with screenshot for wide page', async () => {
    const temp = mkdtempSync(join(tmpdir(), 'mobile-check-'));
    process.env.APP_HOME = join(temp, 'app-home');
    mkdirSync(process.env.APP_HOME, { recursive: true });

    const { url, close } = await startOverflowFixture();

    const browser = new BrowserService();
    const workspaceId = 'ws-mobile';
    const screenshotDir = join(temp, 'shots');
    mkdirSync(screenshotDir, { recursive: true });

    try {
      const findings = await runMobileCheck({
        workspaceId,
        instanceId: 'inst-mobile',
        url,
        runId: 'mobile-int',
        screenshotDir,
        browser,
      });

      const overflow = findings.find(
        (f) => f.category === 'mobile-horizontal-overflow',
      );
      expect(overflow).toBeDefined();
      const shot = overflow?.evidence?.screenshotPath;
      expect(typeof shot).toBe('string');
      expect(shot).toBeTruthy();
    } finally {
      close();
      await browser.onModuleDestroy();
      rmSync(temp, { recursive: true, force: true });
    }
  });
});