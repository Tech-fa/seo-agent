import type { PackJobContext } from '../../../core/sdk';
import { SqliteStore } from '../../../core/store/sqlite-store';
import { StoreService } from '../../../core/store/store.service';
import { getJobError } from '../search-console/agent-jobs';
import * as pullModule from '../search-console/pull';
import { SEO_INDEX_STATE_COLLECTION, type SearchConsoleClient } from '../search-console/types';
import { runIndexFollowupsJob } from './jobs';
import { summarizeIndexCoverage } from './summarize-index';
import { SEO_INDEX_FOLLOWUPS_COLLECTION } from './types';

const URL = 'https://www.example.com/new';
const PROPERTY = 'sc-domain:example.com';
const LOST_PROPERTY = 'sc-domain:lost.example';

describe('daily follow-up of indexing requests', () => {
  let store: StoreService;
  let refusal: Error;
  let sites: string[];

  const addAgent = (id: string, searchConsoleProperty: string) => {
    store.put('instances', {
      id,
      workspaceId: 'ws',
      kindId: 'seo',
      settings: { searchConsoleProperty },
      state: { status: 'idle' },
    });
    store.put(SEO_INDEX_FOLLOWUPS_COLLECTION, {
      instanceId: id,
      url: URL,
      requestedAt: '2026-12-01T00:00:00.000Z',
      inspectDays: 0,
    });
  };
  const runJob = () =>
    runIndexFollowupsJob({
      store,
      connections: {},
      instances: {
        get: (id: string) => store.get('instances', id),
        transitionState: (id: string, state: Record<string, unknown>) =>
          store.patch('instances', id, { state }),
      },
    } as unknown as PackJobContext);
  const followupError = (instanceId: string) => getJobError(store, instanceId, 'index-followups');
  const stateOf = (instanceId: string) => store.get('instances', instanceId)!.state;

  beforeEach(() => {
    store = new StoreService();
    store.attachForTests(new SqliteStore(':memory:'));
    refusal = Object.assign(new Error('You do not own this site. access_token=hidden1'), { status: 403 });
    sites = [PROPERTY];
    jest.spyOn(pullModule, 'createGoogleSearchConsoleClient').mockResolvedValue({
      listSites: async () => sites,
      inspectUrl: async (siteUrl) => {
        if (siteUrl === LOST_PROPERTY) {
          throw refusal;
        }
        return { checked: true };
      },
    } as Partial<SearchConsoleClient> as SearchConsoleClient);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('stores one inspection of the page for each agent', async () => {
    addAgent('a', PROPERTY);
    addAgent('b', PROPERTY);

    await runJob();

    const stored = store.find(SEO_INDEX_STATE_COLLECTION, {});
    const expected = {
      workspaceId: 'ws',
      url: URL,
      siteUrl: PROPERTY,
      inspection: { checked: true },
      inspectedAt: expect.any(String),
    };
    expect(stored).toHaveLength(2);
    expect(stored).toContainEqual(expect.objectContaining({ ...expected, instanceId: 'a' }));
    expect(stored).toContainEqual(expect.objectContaining({ ...expected, instanceId: 'b' }));
  });

  describe('when it fails for one agent', () => {
    beforeEach(() => {
      addAgent('a', LOST_PROPERTY);
      addAgent('b', PROPERTY);
    });

    it('still inspects the pages of the agents after it', async () => {
      await expect(runJob()).rejects.toThrow('do not own');

      expect(store.find(SEO_INDEX_STATE_COLLECTION, { instanceId: 'b' })).toHaveLength(1);
    });

    it('stores the error for that agent only, without tokens', async () => {
      await expect(runJob()).rejects.toThrow();

      expect(followupError('a')).toBe('You do not own this site. access_token=***');
      expect(followupError('b')).toBeNull();
    });

    it('mentions the error in the summary for the agent', async () => {
      await expect(runJob()).rejects.toThrow();

      const summary = await summarizeIndexCoverage({ store, workspaceId: 'ws', instanceId: 'a' });

      expect(summary).toContain('The last daily follow-up failed: You do not own this site.');
    });

    it('tells the owner when the account has lost the property', async () => {
      await expect(runJob()).rejects.toThrow();

      expect(stateOf('a')).toEqual({
        status: 'waiting',
        reason: 'no_property',
        detail: expect.stringContaining(LOST_PROPERTY),
      });
      expect(stateOf('b')).toEqual({ status: 'idle' });
    });

    it('does not stop the agent when only the page is refused', async () => {
      sites = [PROPERTY, LOST_PROPERTY];

      await expect(runJob()).rejects.toThrow();

      expect(stateOf('a')).toEqual({ status: 'idle' });
    });
  });
});
