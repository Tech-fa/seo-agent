import { lookup } from 'node:dns/promises';
import { resolveHost } from './resolve-host';

jest.mock('node:dns/promises', () => ({ lookup: jest.fn() }));
const mockLookup = lookup as unknown as jest.Mock;

const fail = (code: string) => (): Promise<never> =>
  Promise.reject(Object.assign(new Error(code), { code }));

describe('resolveHost', () => {
  beforeEach(() => mockLookup.mockReset());

  it('finds a host', async () => {
    mockLookup.mockResolvedValue({ address: '192.0.2.1', family: 4 });
    expect(await resolveHost('a.example')).toBe('ok');
    expect(mockLookup).toHaveBeenCalledTimes(1);
  });

  it.each(['ENOTFOUND', 'ENODATA'])('asks twice before it says missing (%s)', async (code) => {
    mockLookup.mockImplementation(fail(code));
    expect(await resolveHost('a.example')).toBe('missing');
    expect(mockLookup).toHaveBeenCalledTimes(2);

    mockLookup.mockReset();
    mockLookup.mockImplementationOnce(fail(code)).mockResolvedValue({ address: '192.0.2.1' });
    expect(await resolveHost('a.example')).toBe('ok');
  });

  it.each(['EAI_AGAIN', 'ETIMEOUT', 'ESERVFAIL'])('does not know after %s', async (code) => {
    mockLookup.mockImplementation(fail(code));
    expect(await resolveHost('a.example')).toBe('unknown');
  });

  it('does not wait for ever', async () => {
    mockLookup.mockReturnValue(new Promise(() => undefined));
    expect(await resolveHost('a.example')).toBe('unknown');
  }, 15_000);
});
