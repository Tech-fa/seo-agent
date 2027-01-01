import {
  BACKOFF_MS,
  MAX_RETRIES,
  requestWithRetry,
} from './request-wrapper';

describe('request wrapper (AC-3)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('succeeds after backoff on 429 then 200, and fails after five 500 retries', async () => {
    let attempts429 = 0;
    const retryable = jest.fn(async () => {
      attempts429 += 1;
      if (attempts429 === 1) {
        throw { statusCode: 429 };
      }
      return 'ok';
    });

    const retryPromise = requestWithRetry(retryable, {
      sleepFn: (ms) => jest.advanceTimersByTimeAsync(ms),
    });
    await jest.runAllTimersAsync();
    await expect(retryPromise).resolves.toBe('ok');
    expect(attempts429).toBe(2);

    let attempts500 = 0;
    const failing = jest.fn(async () => {
      attempts500 += 1;
      throw { statusCode: 500 };
    });

    const failPromise = requestWithRetry(failing, {
      sleepFn: (ms) => jest.advanceTimersByTimeAsync(ms),
    });
    const expectation = expect(failPromise).rejects.toEqual({ statusCode: 500 });
    for (let i = 0; i < MAX_RETRIES; i += 1) {
      await jest.advanceTimersByTimeAsync(BACKOFF_MS[i]! + 500);
    }
    await expectation;
    expect(attempts500).toBe(MAX_RETRIES + 1);
  });

  it.each([
    ['status', { status: 503 }],
    ['response.status', { response: { status: 503 } }],
  ])('reads the status from %s', async (_where, error) => {
    const request = jest.fn().mockRejectedValueOnce(error).mockResolvedValue('ok');

    await expect(requestWithRetry(request, { sleepFn: async () => {} })).resolves.toBe('ok');
  });

  it('tries again after a server error that happens to mention a day', async () => {
    const error = { response: { status: 503, data: 'Daily maintenance' } };
    const request = jest.fn().mockRejectedValueOnce(error).mockResolvedValue('ok');

    await expect(requestWithRetry(request, { sleepFn: async () => {} })).resolves.toBe('ok');
  });
});
