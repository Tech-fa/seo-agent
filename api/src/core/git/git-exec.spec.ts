import { assertGitArgsSafe, GitForceForbiddenError } from './git-exec';

describe('git-exec force guard (FR-SAFE-03)', () => {
  it('rejects --force and +refspec', () => {
    expect(() => assertGitArgsSafe(['push', '--force', 'origin', 'main'])).toThrow(
      GitForceForbiddenError,
    );
    expect(() =>
      assertGitArgsSafe(['push', 'origin', '+main:main']),
    ).toThrow(GitForceForbiddenError);
    expect(() => assertGitArgsSafe(['push', 'origin', 'main'])).not.toThrow();
  });
});