import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { google } from 'googleapis';
import { GoogleConnectionProvider } from '../src/core/connections/google-provider';
import { requestWithRetry } from '../src/core/connections/request-wrapper';
import { writeSecrets } from '../src/core/connections/secrets';

/** Status 0 closes the connection without an answer. */
type Answer = { status: number; error?: Record<string, unknown> };

/** Google's own client library, talking to a server on this machine. */
describe('requests to Google that fail', () => {
  let server: Server;
  let rootUrl: string;
  let answers: Answer[];
  let received: number;
  let waits: number[];
  let appHome: string;
  let refreshTimeout: number | undefined;

  const client = async () => {
    writeSecrets(appHome, {
      google: { clientId: 'id', clientSecret: 'secret', refreshToken: 'refresh' },
    });
    const provider = new GoogleConnectionProvider({
      appHome,
      refreshAccessToken: async (oauth) => {
        refreshTimeout = oauth.transporter.defaults?.timeout;
        oauth.setCredentials({ access_token: 'token', expiry_date: Date.now() + 3_600_000 });
      },
    });
    return google.searchconsole({ version: 'v1', auth: await provider.getAuthenticatedClient([]), rootUrl });
  };
  const sleepFn = async (ms: number) => {
    waits.push(ms);
  };
  /** A POST, which the library never repeats itself. */
  const query = async (options = {}) => {
    const searchconsole = await client();
    return requestWithRetry(
      () => searchconsole.searchanalytics.query({ siteUrl: 'sc-domain:example.com', requestBody: {} }),
      { sleepFn, ...options },
    );
  };

  beforeEach(async () => {
    appHome = mkdtempSync(join(tmpdir(), 'google-retry-'));
    received = 0;
    waits = [];
    server = createServer((req, res) => {
      req.resume();
      const answer = answers[Math.min(received, answers.length - 1)]!;
      received += 1;
      if (answer.status === 0) {
        req.socket.destroy();
        return;
      }
      res.writeHead(answer.status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(answer.error ? { error: answer.error } : {}));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    rootUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  });

  afterEach(async () => {
    rmSync(appHome, { recursive: true });
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });

  it.each([408, 429, 500, 503])('tries again after a %i', async (status) => {
    answers = [{ status, error: { code: status, message: 'Try later' } }, { status: 200 }];

    await expect(query()).resolves.toMatchObject({ status: 200 });
    expect(received).toBe(2);
  });

  it.each([400, 401, 403, 404])('gives up at once after a %i', async (status) => {
    answers = [{ status, error: { code: status, message: 'No' } }];

    await expect(query()).rejects.toMatchObject({ status });
    expect(waits).toEqual([]);
  });

  it('stops after five more attempts, with a longer wait each time', async () => {
    answers = [{ status: 503 }];

    await expect(query()).rejects.toMatchObject({ status: 503 });
    expect(received).toBe(6);
    expect(waits.map((ms) => Math.floor(Math.log2(ms / 1000)))).toEqual([0, 1, 2, 3, 4]);
  });

  it('has a time limit for the token and for every request', async () => {
    answers = [{ status: 200 }];

    const { config } = await query();

    expect(refreshTimeout).toBeGreaterThan(0);
    expect(config.timeout).toBeGreaterThan(0);
  });

  it('does not add the attempts the library makes itself for a GET', async () => {
    answers = [{ status: 503 }];
    const searchconsole = await client();

    await expect(requestWithRetry(() => searchconsole.sites.list(), { sleepFn })).rejects.toMatchObject({ status: 503 });
    expect(received).toBe(6);
  });

  it.each([
    ['a reason', { errors: [{ reason: 'dailyLimitExceeded' }], message: 'Quota exceeded' }],
    ['a message', { message: 'Exhausted property tokens per day.', status: 'RESOURCE_EXHAUSTED' }],
    ['Gmail', { message: 'Too many requests: User-rate limit exceeded (Mail sending)' }],
    ['a detail', { message: 'Quota exceeded', details: [{ metadata: { quota_limit: 'QueriesPerDayPerSite' } }] }],
  ])('does not try again when %s says that the daily limit is used up', async (_where, error) => {
    answers = [{ status: 429, error }];

    await expect(query()).rejects.toMatchObject({ status: 429 });
    expect(received).toBe(1);
  });

  it('leaves a GET without any answer to the library', async () => {
    answers = [{ status: 0 }, { status: 200 }];
    const searchconsole = await client();

    await expect(requestWithRetry(() => searchconsole.sites.list(), { sleepFn })).resolves.toMatchObject({ status: 200 });
    expect(waits).toEqual([]);
  });

  it('makes fewer attempts when asked to', async () => {
    answers = [{ status: 503 }];

    await expect(query({ maxRetries: 1 })).rejects.toMatchObject({ status: 503 });
    expect(received).toBe(2);
  });

  it('tries again when an hourly limit is used up', async () => {
    answers = [{ status: 429, error: { message: 'Exhausted property tokens per hour.' } }, { status: 200 }];

    await expect(query()).resolves.toMatchObject({ status: 200 });
  });

  it.each([408, 503])('does not repeat a request that must not happen twice after a %i', async (status) => {
    answers = [{ status }];

    await expect(query({ onlyRetryRefused: true })).rejects.toMatchObject({ status });
    expect(received).toBe(1);
  });

  it('repeats such a request when Google refused it', async () => {
    answers = [{ status: 429 }, { status: 200 }];

    await expect(query({ onlyRetryRefused: true })).resolves.toMatchObject({ status: 200 });
  });
});
