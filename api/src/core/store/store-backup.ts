import Database from 'better-sqlite3';
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { storeDatabasePath } from '../../config/app.config';

export const STORE_BACKUP_RETENTION = 14;
export const STORE_BACKUPS_DIR = 'backups';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function backupDestinationDir(appHome: string): string {
  return join(appHome, STORE_BACKUPS_DIR);
}

export function dailyBackupFileName(nowMs: number): string {
  const day = new Date(nowMs).toISOString().slice(0, 10);
  return `store-${day}.sqlite.bak`;
}

export function backupStoreToPath(
  appHome: string,
  destPath: string,
): void {
  const sourcePath = storeDatabasePath(appHome);
  if (!existsSync(sourcePath)) {
    throw new Error(`No database at ${sourcePath}`);
  }
  mkdirSync(join(destPath, '..'), { recursive: true });
  // A same-day backup reuses the name: keep the one there until this one is complete.
  const partialPath = `${destPath}.partial`;
  // VACUUM INTO refuses to overwrite.
  rmSync(partialPath, { force: true });
  const source = new Database(sourcePath, { readonly: true });
  try {
    // Synchronous on purpose: Database#backup() is async, and closing the
    // connection before it finished crashed the process.
    source.prepare('VACUUM INTO ?').run(partialPath);
    renameSync(partialPath, destPath);
  } finally {
    source.close();
    rmSync(partialPath, { force: true });
  }
}

export function pruneStoreBackups(
  appHome: string,
  keep = STORE_BACKUP_RETENTION,
): void {
  const dir = backupDestinationDir(appHome);
  if (!existsSync(dir)) {
    return;
  }
  const names = readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.startsWith('store-'))
    .map((entry) => entry.name);
  // Left behind when the app was stopped during a backup.
  for (const name of names.filter((n) => n.includes('.sqlite.bak.partial'))) {
    rmSync(join(dir, name), { force: true });
  }
  const files = names
    .filter((name) => name.endsWith('.sqlite.bak'))
    .map((name) => {
      const full = join(dir, name);
      return { full, mtimeMs: statSync(full).mtimeMs };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs);
  for (const entry of files.slice(keep)) {
    rmSync(entry.full, { force: true });
  }
}

export function shouldRunDailyStoreBackup(
  lastBackupAt: string | undefined,
  nowMs: number,
): boolean {
  if (!lastBackupAt) {
    return true;
  }
  const lastMs = Date.parse(lastBackupAt);
  if (Number.isNaN(lastMs)) {
    return true;
  }
  return nowMs - lastMs >= MS_PER_DAY;
}

export interface DailyStoreBackupResult {
  ran: boolean;
  path?: string;
}

export function runDailyStoreBackup(
  appHome: string,
  nowMs: number,
): DailyStoreBackupResult {
  const sourcePath = storeDatabasePath(appHome);
  if (!existsSync(sourcePath)) {
    return { ran: false };
  }
  const dir = backupDestinationDir(appHome);
  mkdirSync(dir, { recursive: true });
  const destPath = join(dir, dailyBackupFileName(nowMs));
  backupStoreToPath(appHome, destPath);
  return { ran: true, path: destPath };
}