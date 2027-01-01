import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppModule } from '../src/app.module';
import { LoopService } from '../src/core/loop/loop.service';
import { readPlatformOperationsConfig } from '../src/core/loop/operations-settings';
import { SqliteStore } from '../src/core/store/sqlite-store';
import * as storeBackup from '../src/core/store/store-backup';
import { StoreService } from '../src/core/store/store.service';
import { LoggingService } from '../src/logging/logging.service';

const START = Date.parse('2026-12-10T12:00:00Z');
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

describe('daily store backup', () => {
  const previousAppHome = process.env.APP_HOME;
  let app: INestApplication;
  let backups: string;
  let store: StoreService;

  const tickAt = (nowMs: number): void => {
    const loop = app.get(LoopService);
    loop.setClockForTests(() => nowMs);
    loop.tickForTests();
  };
  const backedUpAt = () => readPlatformOperationsConfig(store).lastStoreBackupAt;
  const errors = () => app.get(LoggingService).getRecentErrors();
  /** A file where the folder should be makes every backup fail. */
  const blockBackups = () => writeFileSync(backups, 'not a folder');

  beforeEach(async () => {
    // Not removed afterwards: the log opens its file in here later on.
    const appHome = mkdtempSync(join(tmpdir(), 'agent-platform-test-'));
    process.env.APP_HOME = appHome;
    backups = join(appHome, 'backups');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    store = app.get(StoreService);
  });

  afterEach(async () => {
    await app.close();
    process.env.APP_HOME = previousAppHome;
  });

  it('makes a file that opens and holds the stored records', () => {
    store.put('notes', { id: 'n1', text: 'kept' });

    tickAt(START);

    expect(readdirSync(backups)).toEqual(['store-2026-12-10.sqlite.bak']);
    const copy = new SqliteStore(join(backups, 'store-2026-12-10.sqlite.bak'));
    expect(copy.get('notes', 'n1')).toMatchObject({ text: 'kept' });
    copy.close();
    expect(backedUpAt()).toBe('2026-12-10T12:00:00.000Z');
    expect(errors()).toEqual([]);
  });

  it('is not stopped by a half-written file from a crash', () => {
    mkdirSync(backups);
    writeFileSync(join(backups, 'store-2026-12-10.sqlite.bak.partial'), 'half');

    tickAt(START);

    expect(readdirSync(backups)).toEqual(['store-2026-12-10.sqlite.bak']);
    expect(errors()).toEqual([]);
  });

  it('makes the next one a day later', () => {
    tickAt(START);
    tickAt(START + 23 * HOUR);
    expect(readdirSync(backups)).toHaveLength(1);

    tickAt(START + 24 * HOUR);

    expect(readdirSync(backups)).toEqual([
      'store-2026-12-10.sqlite.bak',
      'store-2026-12-11.sqlite.bak',
    ]);
  });

  it('logs a failure, goes on, and does not count it as done', () => {
    blockBackups();

    expect(() => tickAt(START)).not.toThrow();

    expect(errors()).toEqual([
      expect.objectContaining({
        message: expect.stringContaining('Problem with the daily store backup: EEXIST') as string,
        stack: expect.any(String) as string,
      }),
    ]);
    expect(backedUpAt()).toBeUndefined();
  });

  it('tries again an hour after a failure, not at every tick', () => {
    blockBackups();
    tickAt(START);
    rmSync(backups);

    tickAt(START + 59 * MINUTE);
    expect(existsSync(backups)).toBe(false);

    tickAt(START + 60 * MINUTE);
    expect(backedUpAt()).toBe('2026-12-10T13:00:00.000Z');
  });

  describe('with 14 earlier backups', () => {
    const names = Array.from({ length: 14 }, (_, i) => `store-2026-11-${i + 10}.sqlite.bak`);

    beforeEach(() => {
      mkdirSync(backups);
      names.forEach((name, i) => {
        writeFileSync(join(backups, name), name);
        utimesSync(join(backups, name), i + 1, i + 1);
      });
    });

    it('removes the oldest after a new one', () => {
      tickAt(START);

      expect(readdirSync(backups)).toEqual([...names.slice(1), 'store-2026-12-10.sqlite.bak']);
    });

    it('removes half-written files of earlier days', () => {
      writeFileSync(join(backups, 'store-2026-12-01.sqlite.bak.partial'), 'half');
      writeFileSync(join(backups, 'store-2026-12-01.sqlite.bak.partial-journal'), 'half');

      tickAt(START);

      expect(readdirSync(backups)).toEqual([...names.slice(1), 'store-2026-12-10.sqlite.bak']);
    });

    it('leaves a folder with the name of a backup alone', () => {
      mkdirSync(join(backups, 'store-2026-01-01.sqlite.bak'));
      utimesSync(join(backups, 'store-2026-01-01.sqlite.bak'), 0, 0);

      tickAt(START);

      expect(readdirSync(backups)).toContain('store-2026-01-01.sqlite.bak');
      expect(errors()).toEqual([]);
    });

    it('counts the backup as done when removing old ones fails', () => {
      jest.spyOn(storeBackup, 'pruneStoreBackups').mockImplementationOnce(() => {
        throw new Error('no access');
      });

      tickAt(START);

      expect(backedUpAt()).toBe('2026-12-10T12:00:00.000Z');
      expect(errors()).toHaveLength(1);
    });

    it('keeps them all when the new one fails', () => {
      // A folder with a file in it cannot be replaced by the finished backup.
      mkdirSync(join(backups, 'store-2026-12-10.sqlite.bak'));
      writeFileSync(join(backups, 'store-2026-12-10.sqlite.bak', 'x'), 'x');

      tickAt(START);

      expect(readdirSync(backups)).toEqual([...names, 'store-2026-12-10.sqlite.bak']);
      expect(errors()).toHaveLength(1);
    });
  });
});
