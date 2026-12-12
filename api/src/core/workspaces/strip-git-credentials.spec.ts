import { stripGitRemoteCredentials } from './strip-git-credentials';

describe('stripGitRemoteCredentials', () => {
  it('removes userinfo from https remotes', () => {
    expect(
      stripGitRemoteCredentials('https://token@github.com/org/repo.git'),
    ).toBe('https://github.com/org/repo.git');
  });
});