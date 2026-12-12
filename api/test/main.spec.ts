import { LISTEN_HOST } from '../src/config/app.config';

describe('API listen address', () => {
  it('binds to 127.0.0.1 only (NFR-SEC-01)', () => {
    expect(LISTEN_HOST).toBe('127.0.0.1');
  });
});