import { appendFileSync } from 'node:fs';
import { SqliteStore } from '../../src/core/store/sqlite-store';

const [dbPath, progressPath] = process.argv.slice(2);
if (!dbPath || !progressPath) {
  process.exit(2);
}

const store = new SqliteStore(dbPath);

for (let i = 0; i < 1000; i += 1) {
  store.transaction((tx) => {
    tx.put('crash_docs', {
      id: `doc-${i}`,
      workspaceId: 'ws-crash',
      index: i,
    });
    appendFileSync(progressPath, `${i}\n`);
  });
}

store.close();
process.exit(0);