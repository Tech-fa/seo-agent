import { existsSync, mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { LoggingService } from '../src/logging/logging.service';

describe('rotating error log (NFR-OBS-02)', () => {
  let app: INestApplication;
  let appHome: string;
  const previousAppHome = process.env.APP_HOME;

  beforeAll(async () => {
    appHome = mkdtempSync(join(tmpdir(), 'agent-platform-test-'));
    process.env.APP_HOME = appHome;

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    process.env.APP_HOME = previousAppHome;
  });

  it('records errors to APP_HOME/logs and exposes GET /api/logs/errors', async () => {
    const logging = app.get(LoggingService);
    const message = 'synthetic test failure for WI-3001';
    logging.logError(message, new Error('fixture stack'));

    const res = await request(app.getHttpServer())
      .get('/api/logs/errors')
      .expect(200);

    const errors = res.body.errors as { message: string }[];
    expect(errors.some((e) => e.message === message)).toBe(true);

    const logFile = logging.getLogFilePathForToday();
    expect(existsSync(join(appHome, 'logs'))).toBe(true);
    expect(existsSync(logFile)).toBe(true);
  });

  it('goes on when the log file cannot be written', async () => {
    const logFileName = basename(app.get(LoggingService).getLogFilePathForToday());
    process.env.APP_HOME = mkdtempSync(join(tmpdir(), 'agent-platform-test-'));
    // A folder in the place of the log file.
    mkdirSync(join(process.env.APP_HOME, 'logs', logFileName), { recursive: true });

    const reported = new Promise((resolve) => {
      jest.spyOn(console, 'error').mockImplementation((...args) => resolve(args));
    });

    const logging = new LoggingService();

    expect(await reported).toEqual([
      'Could not write to the log file:',
      expect.objectContaining({ code: 'EISDIR' }),
    ]);
    logging.logError('still recorded');
    expect(logging.getRecentErrors()).toEqual([
      expect.objectContaining({ message: 'still recorded' }),
    ]);
    jest.restoreAllMocks();
  });
});
