function encodeSubject(subject: string): string {
  if (/^[\x20-\x7E]*$/.test(subject)) {
    return subject;
  }
  const encoded = Buffer.from(subject, 'utf8').toString('base64');
  return `=?UTF-8?B?${encoded}?=`;
}

export interface PlainTextMessageInput {
  from: string;
  to: string;
  subject: string;
  body: string;
}

/** Build a minimal RFC 5322 plain-text message (CRLF line endings). */
export function buildRfc5322PlainText(input: PlainTextMessageInput): string {
  const lines = [
    `From: ${input.from}`,
    `To: ${input.to}`,
    `Subject: ${encodeSubject(input.subject)}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: 8bit',
    '',
    input.body.replace(/\r?\n/g, '\r\n'),
  ];
  return `${lines.join('\r\n')}\r\n`;
}

export function toGmailRaw(message: string): string {
  return Buffer.from(message, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}