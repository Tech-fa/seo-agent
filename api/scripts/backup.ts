#!/usr/bin/env node
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { mkdirSync } from 'node:fs';
import { resolveAppHome, storeDatabasePath } from '../src/config/app.config';
import { backupStoreToPath } from '../src/core/store/store-backup';

function main(): void {
  const appHome = resolveAppHome();
  const sourcePath = storeDatabasePath(appHome);
  if (!existsSync(sourcePath)) {
    console.error(`No database at ${sourcePath}`);
    process.exit(1);
  }

  const destArg = process.argv[2];
  const destPath = destArg
    ? resolve(destArg)
    : resolve(appHome, `store-${new Date().toISOString().replace(/[:.]/g, '-')}.sqlite.bak`);

  mkdirSync(dirname(destPath), { recursive: true });
  backupStoreToPath(appHome, destPath);
  console.log(`Backed up store to ${destPath}`);
}

main();