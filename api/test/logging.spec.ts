import { existsSync } from 'node:fs';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
});