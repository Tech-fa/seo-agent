export type LoginWallKind = 'none' | 'login' | 'second_factor' | 'captcha';

export interface LoginWallDetection {
  kind: LoginWallKind;
}

const SIGN_IN_URL_RE =
  /accounts\.google\.com|\/signin|\/login|\/auth\/|oauth|openid/i;

const CAPTCHA_MARKERS = [
  'g-recaptcha',
  'hcaptcha',
  'cf-turnstile',
  'recaptcha',
  'captcha',
  'arkose',
];

function parseHtmlFields(html: string): {
  hasPassword: boolean;
  hasOneTimeCode: boolean;
} {
  const lower = html.toLowerCase();
  const hasPassword =
    /<input[^>]+type=["']password["']/i.test(html) ||
    /autocomplete=["'][^"']*password/i.test(lower);

  const hasOneTimeCode =
    /autocomplete=["']one-time-code["']/i.test(html) ||
    /<input[^>]+(name|id|placeholder)=["'][^"']*(otp|one[- ]?time|verification code|2-step|totp)/i.test(
      html,
    );

  return { hasPassword, hasOneTimeCode };
}

function htmlLooksLikeCaptcha(html: string): boolean {
  const lower = html.toLowerCase();
  return CAPTCHA_MARKERS.some((marker) => lower.includes(marker));
}

/** Detect login walls, second factor, or captcha from URL and HTML (no live network). */
export function detectLoginWall(
  url: string,
  html: string,
): LoginWallDetection {
  if (htmlLooksLikeCaptcha(html)) {
    return { kind: 'captcha' };
  }

  const { hasPassword, hasOneTimeCode } = parseHtmlFields(html);
  const signInUrl = SIGN_IN_URL_RE.test(url);

  if (hasOneTimeCode || /challenge|2-step|verify|totp/i.test(url)) {
    return { kind: 'second_factor' };
  }

  if (hasPassword || signInUrl) {
    return { kind: 'login' };
  }

  return { kind: 'none' };
}