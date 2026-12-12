import { describe, expect, it } from 'vitest';
import { router } from './index';

describe('console routes', () => {
  it('registers shell routes', () => {
    const names = router.getRoutes().map((r) => r.name);
    expect(names).toEqual(
      expect.arrayContaining([
        'home',
        'workspace',
        'instance',
        'agents',
        'tasks',
        'approvals',
        'settings',
      ]),
    );
  });
});