interface Hunk {
  before: string;
  after: string;
}

interface FileDiff {
  /** Text files in which code samples and sentences are only examples. */
  isMarkdown: boolean;
  hunks: Hunk[];
}

/** The text each part of a unified diff had before and has after, grouped by file. */
function parseDiff(diff: string): FileDiff[] {
  let file: FileDiff = { isMarkdown: false, hunks: [] };
  let hunk: Hunk | null = null;
  const files = [file];
  for (const line of diff.split('\n')) {
    if (line.startsWith('diff --git ')) {
      file = { isMarkdown: /\.md"?\s*$/i.test(line), hunks: [] };
      files.push(file);
      hunk = null;
    } else if (line.startsWith('@@')) {
      hunk = null;
    } else {
      if (!hunk) {
        hunk = { before: '', after: '' };
        file.hunks.push(hunk);
      }
      const text = `${line.slice(1)}\n`;
      if (!line.startsWith('+')) {
        hunk.before += text;
      }
      if (!line.startsWith('-')) {
        hunk.after += text;
      }
    }
  }
  return files;
}

/** How far a tag, object or expression is followed. Keeps the time short for very long lines. */
const REACH = 1_000;
/** A diff with more mentions than this takes too long to read, so a person has to look at it. */
const MAX_MENTIONS = 20_000;
const CLOSERS: Record<string, string> = { '(': ')', '[': ']', '{': '}' };

/** `rel="canonical"`, `rel: 'canonical'`, `'rel' => 'canonical'` or `('rel', 'canonical')`. */
const REL =
  /(?<![\w-])rel["'\]]{0,2}\s{0,9}(=>|[:=,])[\s\\{"'`:]{0,9}(?:[\w-]{1,30}\s{1,9}){0,3}canonical(?![\w-])/gi;
const HREF = /(?<![\w-])(v-bind:|:|\[)?href["'\]]{0,2}\s{0,9}(?:=>|[:=])/gi;
/** `canonical: x`, `canonicalUrl = x`, `meta['canonical'] = x`, `canonical="/"` or `'canonical' => x`. */
const NAMED =
  /(?<![\w$.-])([\w$.-]{0,40}canonical[\w-]{0,40})(\??\s{0,9}:\s{0,9}[\w.]{1,40}(?=\s{0,9}=)|["'\]]{0,2}\??)\s{0,9}(=>|=(?!=)|:)/gi;
const SETTER = /\bset\w{0,40}canonical\w{0,40}\s?\(/gi;
const TEMPLATE_BLOCK = /(?:@section\(|\bblock\s|\bcontent_for\W)\W{0,9}canonical\b/gi;
/** Parts of a tag or object that can decide the address without naming `href`. */
const OTHER_SOURCES = /\.\.\.|\bv-bind=|\{[{%]|[%}]\}|<[?%]|[?%]>/;

/** The code without layout, so that only a change of its meaning counts. */
function normalized(code: string): string {
  const compact = code
    .replace(code.includes('${') ? /'/g : /['`]/g, '"')
    .replace(/"[^"]*"|\s+/g, (part) => (part.startsWith('"') ? part : ''))
    .replace(/,(?=[)\]}])|[,;]$|\/?>$/g, '');
  const address = /^\{?"?([^"{}$<>]*)"?\}?$/.exec(compact)?.[1];
  return address?.includes('/') ? address.trim() : compact;
}

/** The end of an expression: the comma, bracket or line end that does not belong to it. */
function expressionEnd(text: string, start: number): number {
  const limit = Math.min(text.length, start + REACH);
  const open: string[] = [];
  let quote = '';
  for (let i = start; i < limit; i += 1) {
    const char = text[i]!;
    if (quote) {
      if (char === quote || (char === '\n' && quote !== '`')) {
        quote = '';
      }
    } else if ('"\'`'.includes(char)) {
      quote = char;
    } else if (CLOSERS[char]) {
      open.push(CLOSERS[char]);
    } else if (open.length > 0) {
      if (char === open.at(-1)) {
        open.pop();
      }
    } else if (',;)]}'.includes(char)) {
      return i;
    } else if (char === '\n') {
      const goesOn =
        /(?:^|[=+?:&|.])\s*$/.test(text.slice(Math.max(start, i - 20), i)) ||
        /^\s{0,200}[?:+&|.]/.test(text.slice(i, i + 200));
      if (!goesOn) {
        return i;
      }
    }
  }
  return limit;
}

/** The value after `=` in a tag, such as `"/"`, `{url}`, `{base}/a` or `/a`. */
function attributeEnd(text: string, start: number): number {
  const limit = Math.min(text.length, start + REACH);
  let i = start;
  while (i < limit && !/[\s>]/.test(text[i]!)) {
    const char = text[i]!;
    if ('"\'`'.includes(char)) {
      const length = text.slice(i + 1, limit).indexOf(char);
      i = length < 0 ? limit : i + length + 2;
    } else if (char === '{') {
      i = expressionEnd(text, i + 1) + 1;
    } else {
      i += 1;
    }
  }
  return i;
}

function valueAt(text: string, start: number, isAttribute: boolean): string {
  const from = start + /^\s{0,99}/.exec(text.slice(start, start + 99))![0].length;
  const end = isAttribute ? attributeEnd(text, from) : expressionEnd(text, from);
  return text.slice(from, end);
}

/** Where a tag ends. A `>` in quotes, braces, `?>`, `%>`, `->` or `=>` does not end it. */
function tagEnd(text: string, start: number): number {
  const limit = Math.min(text.length, start + REACH);
  let quote = '';
  let depth = 0;
  for (let i = start; i < limit; i += 1) {
    const char = text[i]!;
    if (quote) {
      quote = char === quote ? '' : quote;
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === '{') {
      depth += 1;
    } else if (char === '}') {
      depth -= 1;
    } else if (char === '>' && depth <= 0 && !'?%-='.includes(text[i - 1] ?? '')) {
      return i + 1;
    }
  }
  return limit;
}

/** The inside of the brackets around `index`, up to where the text ends when they are not in it. */
function insideBrackets(text: string, index: number): { inside: string; opened: boolean } {
  let start = index;
  let depth = 0;
  const first = Math.max(0, index - REACH);
  while (start > first) {
    const char = text[start - 1]!;
    if (')]}'.includes(char)) {
      depth += 1;
    } else if (CLOSERS[char]) {
      if (depth === 0) {
        break;
      }
      depth -= 1;
    }
    start -= 1;
  }
  let end = index;
  depth = 0;
  const last = Math.min(text.length, index + REACH);
  while (end < last) {
    const char = text[end]!;
    if (CLOSERS[char]) {
      depth += 1;
    } else if (')]}'.includes(char)) {
      if (depth === 0) {
        break;
      }
      depth -= 1;
    }
    end += 1;
  }
  return { inside: text.slice(start, end), opened: start > first };
}

/** A YAML line that is only `rel: canonical`, with or without the dash of its list item. */
const YAML_REL = /^([ \t]*(?:- +)*)rel:[ \t]*(["']?)canonical\2[ \t\r]*$/i;

/** The lines of the YAML list item around the `rel` at `index`, or null when it is not YAML. */
function yamlItem(text: string, index: number): string | null {
  const first = Math.max(0, index - REACH);
  const lines = text.slice(first, index + REACH).split('\n');
  const row = text.slice(first, index).split('\n').length - 1;
  const lead = YAML_REL.exec(lines[row]!)?.[1];
  if (lead === undefined) {
    return null;
  }
  const isInside = (line = '') => /^[ \t]*/.exec(line)![0].length >= lead.length && line.trim() !== '';
  const startsItem = (line = '') => /^[ \t]*(?:- +)+$/.test(line.slice(0, lead.length));
  let start = row;
  while (start > 0 && !startsItem(lines[start]) && (isInside(lines[start - 1]) || startsItem(lines[start - 1]))) {
    start -= 1;
  }
  let end = row + 1;
  while (isInside(lines[end])) {
    end += 1;
  }
  return lines.slice(start, end).map((line) => line.slice(lead.length)).join('\n');
}

/** The address of a link tag or object, or all of it when more than one part can decide it. */
function linkTarget(code: string, isTag: boolean): string {
  const hrefs = [...code.matchAll(HREF)];
  const [href] = hrefs;
  if (!href || hrefs.length > 1) {
    return normalized(code);
  }
  const value = valueAt(code, href.index + href[0].length, isTag);
  if (OTHER_SOURCES.test(code.replace(value, ''))) {
    return normalized(code);
  }
  return `${href[1]?.replace('v-bind', '') ?? ''}${normalized(isTag ? value.replaceAll('&amp;', '&') : value)}`;
}

/** What the `rel` at `index` belongs to, or null when it is only part of a sentence. */
function linkAt(
  text: string,
  index: number,
  separator: string,
  code: string,
  isMarkdown: boolean,
): string | null {
  const head = text.slice(Math.max(0, index - REACH), index);
  // `link.rel = 'canonical'` stands next to `link.href = …`.
  if (separator !== '=' || head.endsWith('.')) {
    return `link ${linkTarget(yamlItem(text, index) ?? insideBrackets(text, index).inside, false)}`;
  }
  const tag = [...head.matchAll(/<[a-z][\w.:-]*/gi)].at(-1);
  const start = index - head.length + (tag?.index ?? 0);
  if (tag && tagEnd(text, start) > index) {
    return `link ${linkTarget(text.slice(start, tagEnd(text, start)), true)}`;
  }
  const line = head.slice(head.lastIndexOf('\n') + 1);
  const header = /<([^<>]*)>[^<>,]*$/.exec(line);
  if (header && !/^\/?[a-z][\w-]*(?:\s|$)/i.test(header[1]!)) {
    return `header ${normalized(header[1]!)}`;
  }
  if (isMarkdown || !/["'`{]/.test(code)) {
    return null;
  }
  if (!head.includes('<')) {
    // The tag began before the lines that the diff shows, or the language has brackets for it.
    const { inside, opened } = insideBrackets(text, index);
    const from = index - head.length;
    return `link ${linkTarget(opened ? inside : text.slice(from, tagEnd(text, from)), true)}`;
  }
  return /<[a-z]/i.test(line) ? null : `line ${normalized(line + code)}`;
}

function endsInQuotes(line: string): boolean {
  return /["'`]/.test(line.replace(/\\.|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`/g, ''));
}

/** `canonical:` with nothing after it, above the next key of the same list. */
function isEmptyKey(text: string, index: number, end: number): boolean {
  const next = /^[ \t]*\n([ \t]*)[\w-]+:\s/.exec(text.slice(end, end + REACH));
  const indent = /(?:^|\n)([ \t]*)$/.exec(text.slice(Math.max(0, index - REACH), index));
  return !!next && !!indent && next[1]!.length <= indent[1]!.length;
}

function isKey(text: string, index: number, value: string): boolean {
  const head = text.slice(Math.max(0, index - REACH), index);
  const outside = head.split('\n').at(-1)!.replace(/["'`]$/, '');
  // In a longer line the quotes cannot be told apart.
  const isCut = index > REACH && !head.includes('\n');
  return (
    /(?:^|[{,([;?])\s*$/.test(outside) &&
    (isCut || !endsInQuotes(outside)) &&
    // A sentence, such as "Canonical: the main address."
    !/^(?!await|new|typeof)[a-z]+(?: (?!as )[a-z',.]+){2,}\s*$/i.test(value)
  );
}

interface Declaration {
  index: number;
  /** Its kind and its address, or its code when that is not one plain address. */
  says: string;
}

function canonicalDeclarations(text: string, isMarkdown: boolean): Declaration[] {
  const found: Declaration[] = [];
  const isCommentedLine = (index: number) =>
    /(?:^|\n)[ \t]*(?:\/\/|#\s)[^\n]*$/.test(text.slice(Math.max(0, index - REACH), index));

  for (const match of text.matchAll(NAMED)) {
    const [code, name, , separator] = match;
    const end = match.index + code.length;
    const isAttribute = separator === '=' && /["'{]/.test(text[end] ?? '');
    const value = isEmptyKey(text, match.index, end) ? '' : valueAt(text, end, isAttribute);
    const counts =
      separator === ':'
        ? isKey(text, match.index, value)
        : !isMarkdown || '\n'.includes(text[match.index - 1] ?? '');
    if (counts && !isCommentedLine(match.index)) {
      found.push({ index: match.index, says: `${name} ${normalized(value)}` });
    }
  }
  for (const { 0: code, 1: separator, index } of text.matchAll(REL)) {
    const link = isCommentedLine(index) ? null : linkAt(text, index, separator!, code, isMarkdown);
    if (link !== null) {
      found.push({ index, says: link });
    }
  }
  for (const { 0: code, index } of text.matchAll(SETTER)) {
    if (!isCommentedLine(index)) {
      const { inside } = insideBrackets(text, index + code.length);
      found.push({ index, says: `${code} ${normalized(inside)}` });
    }
  }
  for (const { index } of text.matchAll(TEMPLATE_BLOCK)) {
    const line = text.slice(index, index + REACH).split('\n')[0]!;
    found.push({ index, says: `block ${normalized(line)}` });
  }
  return found;
}

const COMMENTS = [
  { open: /<!--/g, close: '-->' },
  // Not `image/*`, `*/*` or `"/*"`, nor a path on a line of its own as in `_headers`.
  { open: /(?<![\w*"'`])\/\*(?!\s*\n\s+[\w-]+:\s)/g, close: '*/' },
  // Not a block of Svelte.
  { open: /\{#(?!(?:if|each|key|await|snippet)\b)/g, close: '#}' },
  { open: /\{\{--/g, close: '--}}' },
  { open: /\{%-?\s{0,9}comment\b/g, close: 'endcomment' },
];

/** The canonicals of one file, in order: all of them, and those outside comments. */
function readDeclarations(texts: string[], isMarkdown: boolean): { all: string[]; live: string[] } {
  const all: string[] = [];
  const live: string[] = [];
  for (const raw of texts) {
    const text = isMarkdown ? withoutSamples(raw) : raw;
    const comments = commentRanges(text);
    for (const { index, says } of canonicalDeclarations(text, isMarkdown)) {
      all.push(says);
      if (!comments.some(([start, end]) => start < index && index < end)) {
        live.push(says);
      }
    }
  }
  return { all, live };
}

/**
 * Markdown without its code samples. A block counts as one only when the diff shows its opening
 * line with a language: a bare fence may just as well be the end of a block further up.
 */
function withoutSamples(markdown: string): string {
  return markdown
    .replace(/^ {0,3}(`{3,}|~{3,})[ \t]*[\w{][^\n`]*\n[\s\S]*?(?:^ {0,3}\1[`~]*[ \t\r]*$|$(?![\s\S]))/gm, '')
    .replace(/(?<!`)(`{1,9})[^`\n]+\1(?!`)/g, '');
}

function commentRanges(text: string): [number, number][] {
  const ranges: [number, number][] = [];
  for (const { open, close } of COMMENTS) {
    let end = 0;
    for (const { index } of text.matchAll(open)) {
      if (index >= end) {
        const closed = text.indexOf(close, index);
        end = closed < 0 ? text.length : closed;
        // Most comments are about something else.
        if (/canonical/i.test(text.slice(index, end))) {
          ranges.push([index, end]);
        }
      }
    }
  }
  return ranges;
}

function hasAllInOrder(after: string[], before: string[]): boolean {
  let from = 0;
  return before.every((declaration) => {
    from = after.indexOf(declaration, from) + 1;
    return from > 0;
  });
}

/**
 * True when a file no longer has all its canonicals in the same order, or has put one in a
 * comment. New ones are fine. What cannot be read as one address must stay as it is.
 */
export function losesCanonical(diff: string): boolean {
  const mentions = diff.match(/canonical/gi)?.length ?? 0;
  if (mentions === 0 || mentions > MAX_MENTIONS) {
    return mentions > 0;
  }
  return parseDiff(diff).some(({ hunks, isMarkdown }) => {
    const before = readDeclarations(hunks.map((hunk) => hunk.before), isMarkdown);
    const after = readDeclarations(hunks.map((hunk) => hunk.after), isMarkdown);
    return !hasAllInOrder(after.all, before.all) || !hasAllInOrder(after.live, before.live);
  });
}
