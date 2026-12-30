import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Every test file gets its own APP_HOME. Without this, anything that boots the
// real StoreModule writes to ~/.agent-platform/store.sqlite, the store the dev
// server uses, and leaves workspaces there whose temp folders are later deleted.
const appHome = mkdtempSync(join(tmpdir(), 'agent-platform-jest-'));
process.env.APP_HOME = appHome;

afterAll(() => {
  rmSync(appHome, { recursive: true, force: true });
});
