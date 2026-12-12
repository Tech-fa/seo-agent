#!/usr/bin/env node
import Database from 'better-sqlite3';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  resolveAppHome,
  storeDatabasePath,
} from '../src/config/app.config';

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

  const source = new Database(sourcePath, { readonly: true });
  try {
    source.backup(destPath);
    console.log(`Backed up store to ${destPath}`);
  } finally {
    source.close();
  }
}

main();