#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import Database from 'better-sqlite3';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { DEFAULT_LAUNCH_AGENT_LABEL } from '../src/core/loop/operations-settings';
import {
  logsDirectory,
  resolveAppHome,
  storeDatabasePath,
} from '../src/config/app.config';
import {
  PLATFORM_CONFIG_COLLECTION,
  PLATFORM_CONFIG_ID,
} from '../src/core/loop/loop.types';

export interface LaunchdPlistInput {
  label: string;
  repoRoot: string;
  appHome: string;
  nodePath?: string;
}

export interface LaunchdPlist {
  label: string;
  path: string;
  xml: string;
}

export function resolveRepoRoot(startDir: string): string {
  let dir = resolve(startDir);
  for (let i = 0; i < 6; i += 1) {
    if (existsSync(join(dir, 'package.json')) && existsSync(join(dir, 'api'))) {
      return dir;
    }
    const parent = dirname(dir);
    if (parent === dir) {
      break;
    }
    dir = parent;
  }
  throw new Error('Could not find repository root (package.json + api/)');
}

export function resolveNodeBinary(): string {
  return process.execPath;
}

export function readLaunchAgentLabelFromStore(appHome: string): string | null {
  const dbPath = storeDatabasePath(appHome);
  if (!existsSync(dbPath)) {
    return null;
  }
  try {
    const db = new Database(dbPath, { readonly: true });
    try {
      const row = db
        .prepare(
          `SELECT body FROM ${PLATFORM_CONFIG_COLLECTION} WHERE id = ? LIMIT 1`,
        )
        .get(PLATFORM_CONFIG_ID) as { body?: string } | undefined;
      if (!row?.body) {
        return null;
      }
      const body = JSON.parse(row.body) as { launchAgentLabel?: string };
      const label = body.launchAgentLabel?.trim();
      return label && label.length > 0 ? label : null;
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

export function resolveLaunchAgentLabel(
  appHome: string,
  cliLabel?: string,
): string {
  if (cliLabel?.trim()) {
    return cliLabel.trim();
  }
  const fromEnv = process.env.LAUNCH_AGENT_LABEL?.trim();
  if (fromEnv) {
    return fromEnv;
  }
  const fromStore = readLaunchAgentLabelFromStore(appHome);
  if (fromStore) {
    return fromStore;
  }
  return DEFAULT_LAUNCH_AGENT_LABEL;
}

export function buildLaunchdPlist(input: LaunchdPlistInput): LaunchdPlist {
  const node = input.nodePath ?? resolveNodeBinary();
  const mainJs = join(input.repoRoot, 'api', 'dist', 'main.js');
  const logsDir = logsDirectory(input.appHome);
  const stdoutPath = join(logsDir, 'launchd.stdout.log');
  const stderrPath = join(logsDir, 'launchd.stderr.log');
  const label = input.label;
  const plistPath = join(
    homedir(),
    'Library',
    'LaunchAgents',
    `${label}.plist`,
  );

  const dict: Record<string, unknown> = {
    Label: label,
    ProgramArguments: [node, mainJs],
    WorkingDirectory: input.repoRoot,
    RunAtLoad: true,
    KeepAlive: true,
    EnvironmentVariables: {
      APP_HOME: input.appHome,
      NODE_ENV: 'production',
    },
    StandardOutPath: stdoutPath,
    StandardErrorPath: stderrPath,
  };

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
${plistEntry('Label', dict.Label as string)}
${plistArray('ProgramArguments', dict.ProgramArguments as string[])}
${plistEntry('WorkingDirectory', dict.WorkingDirectory as string)}
${plistBool('RunAtLoad', true)}
${plistBool('KeepAlive', true)}
${plistEnv(dict.EnvironmentVariables as Record<string, string>)}
${plistEntry('StandardOutPath', stdoutPath)}
${plistEntry('StandardErrorPath', stderrPath)}
</dict>
</plist>
`;

  return { label, path: plistPath, xml };
}

function plistEntry(key: string, value: string): string {
  return `  <key>${escapeXml(key)}</key>\n  <string>${escapeXml(value)}</string>`;
}

function plistBool(key: string, value: boolean): string {
  return `  <key>${escapeXml(key)}</key>\n  <${value ? 'true' : 'false'}/>`;
}

function plistArray(key: string, values: string[]): string {
  const items = values
    .map((v) => `    <string>${escapeXml(v)}</string>`)
    .join('\n');
  return `  <key>${escapeXml(key)}</key>\n  <array>\n${items}\n  </array>`;
}

function plistEnv(vars: Record<string, string>): string {
  const pairs = Object.entries(vars)
    .map(
      ([k, v]) =>
        `    <key>${escapeXml(k)}</key>\n    <string>${escapeXml(v)}</string>`,
    )
    .join('\n');
  return `  <key>EnvironmentVariables</key>\n  <dict>\n${pairs}\n  </dict>`;
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function launchAgentsPlistPath(label: string): string {
  return join(homedir(), 'Library', 'LaunchAgents', `${label}.plist`);
}

function parseArgs(argv: string[]): {
  command: 'install' | 'uninstall';
  dryRun: boolean;
  label?: string;
} {
  const rest = argv.slice(2);
  const command = rest.find((a) => a === 'install' || a === 'uninstall');
  if (command !== 'install' && command !== 'uninstall') {
    throw new Error('Usage: launchd.ts install|uninstall [--dry-run] [--label name]');
  }
  const dryRun = rest.includes('--dry-run');
  const labelIdx = rest.indexOf('--label');
  const label =
    labelIdx >= 0 && rest[labelIdx + 1] ? rest[labelIdx + 1] : undefined;
  return { command, dryRun, label };
}

function launchctlGuiDomain(): string {
  const uid = execFileSync('id', ['-u'], { encoding: 'utf8' }).trim();
  return `gui/${uid}`;
}

function installAgent(dryRun: boolean, cliLabel?: string): void {
  const appHome = resolveAppHome();
  const repoRoot = resolveRepoRoot(__dirname);
  const label = resolveLaunchAgentLabel(appHome, cliLabel);
  mkdirSync(logsDirectory(appHome), { recursive: true });
  const plist = buildLaunchdPlist({ label, repoRoot, appHome });
  if (dryRun) {
    process.stdout.write(plist.xml);
    return;
  }
  mkdirSync(dirname(plist.path), { recursive: true });
  writeFileSync(plist.path, plist.xml, { mode: 0o644 });
  const domain = launchctlGuiDomain();
  try {
    execFileSync('launchctl', ['bootout', domain, plist.path], {
      stdio: 'ignore',
    });
  } catch {
    /* not loaded */
  }
  execFileSync('launchctl', ['bootstrap', domain, plist.path], {
    stdio: 'inherit',
  });
  console.log(`Installed launch agent ${label} → ${plist.path}`);
}

function uninstallAgent(dryRun: boolean, cliLabel?: string): void {
  const appHome = resolveAppHome();
  const label = resolveLaunchAgentLabel(appHome, cliLabel);
  const plistPath = launchAgentsPlistPath(label);
  if (dryRun) {
    console.log(`Would unload ${plistPath} and remove the plist`);
    return;
  }
  const domain = launchctlGuiDomain();
  if (existsSync(plistPath)) {
    try {
      execFileSync('launchctl', ['bootout', domain, plistPath], {
        stdio: 'inherit',
      });
    } catch {
      /* already stopped */
    }
    rmSync(plistPath, { force: true });
  }
  console.log(`Removed launch agent ${label}`);
}

function main(): void {
  const { command, dryRun, label } = parseArgs(process.argv);
  if (command === 'install') {
    installAgent(dryRun, label);
    return;
  }
  uninstallAgent(dryRun, label);
}

if (require.main === module) {
  main();
}