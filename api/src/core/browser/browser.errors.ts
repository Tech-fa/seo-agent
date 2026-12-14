export class BrowserBlockedUrlError extends Error {
  readonly code = 'browser_url_blocked' as const;

  constructor(url: string) {
    super(`URL is blocked for this agent kind: ${url}`);
    this.name = 'BrowserBlockedUrlError';
  }
}

export class BrowserSensitiveFieldError extends Error {
  readonly code = 'browser_sensitive_field' as const;

  constructor() {
    super('Refusing to type into password or one-time-code fields');
    this.name = 'BrowserSensitiveFieldError';
  }
}