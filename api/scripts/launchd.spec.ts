import { join } from 'node:path';
import { logsDirectory } from '../src/config/app.config';
import { buildLaunchdPlist } from './launchd';

describe('launchd (AC-1)', () => {
  const repoRoot = '/Users/you/projects/seo-agent';
  const appHome = '/Users/you/.agent-platform';
  const nodePath = '/usr/local/bin/node';

  it('builds a plist with program, working directory, KeepAlive and log paths', () => {
    const plist = buildLaunchdPlist({
      label: 'local.agent-platform',
      repoRoot,
      appHome,
      nodePath,
    });

    expect(plist.label).toBe('local.agent-platform');
    expect(plist.path).toContain('local.agent-platform.plist');

    expect(plist.xml).toContain('<key>ProgramArguments</key>');
    expect(plist.xml).toContain(
      `<string>${nodePath}</string>`,
    );
    expect(plist.xml).toContain(
      `<string>${join(repoRoot, 'api', 'dist', 'main.js')}</string>`,
    );
    expect(plist.xml).toContain(
      `<string>${repoRoot}</string>`,
    );
    expect(plist.xml).toContain('<key>KeepAlive</key>');
    expect(plist.xml).toContain('<true/>');
    expect(plist.xml).toContain(
      `<string>${join(logsDirectory(appHome), 'launchd.stdout.log')}</string>`,
    );
    expect(plist.xml).toContain(
      `<string>${join(logsDirectory(appHome), 'launchd.stderr.log')}</string>`,
    );
    expect(plist.xml).toContain('<key>EnvironmentVariables</key>');
    expect(plist.xml).toContain(`<string>${appHome}</string>`);
  });
});