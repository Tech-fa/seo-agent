/** Remove userinfo from a git remote URL (FR-WS-02, D2). */
export function stripGitRemoteCredentials(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) {
    return trimmed;
  }

  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      parsed.username = '';
      parsed.password = '';
      let out = parsed.toString();
      if (out.endsWith('/') && !trimmed.endsWith('/')) {
        out = out.slice(0, -1);
      }
      return out;
    } catch {
      return trimmed.replace(/^(.*:\/\/)(?:[^@/]+@)/, '$1');
    }
  }

  return trimmed;
}