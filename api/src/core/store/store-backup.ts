import Database from 'better-sqlite3';
import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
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
  // VACUUM INTO refuses to overwrite, and a same-day backup reuses the name.
  rmSync(destPath, { force: true });
  const source = new Database(sourcePath, { readonly: true });
  try {
    // Synchronous on purpose: Database#backup() is async, and closing the
    // connection before it finished crashed the process.
    source.prepare('VACUUM INTO ?').run(destPath);
  } finally {
    source.close();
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
  const files = readdirSync(dir)
    .filter((name) => name.startsWith('store-') && name.endsWith('.sqlite.bak'))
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
  pruneStoreBackups(appHome, STORE_BACKUP_RETENTION);
  return { ran: true, path: destPath };
}