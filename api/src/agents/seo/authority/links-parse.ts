/**
 * Parse Search Console Links export (CSV) into normalized referring domains.
 * Supports the "Top linking sites" export with a Site / Domain column.
 */
export function parseReferringDomainsFromLinksExport(
  exportText: string,
): string[] {
  const lines = exportText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  if (lines.length === 0) {
    return [];
  }

  const headerIndex = lines.findIndex((line) => {
    const lower = line.toLowerCase();
    return (
      lower.includes('site') ||
      lower.includes('domain') ||
      lower.includes('linking site')
    );
  });
  const headerLine =
    headerIndex >= 0 ? lines[headerIndex] : lines[0] ?? '';
  const columns = splitCsvRow(headerLine).map((cell) => cell.toLowerCase());
  const domainCol = columns.findIndex(
    (name) =>
      name === 'site' ||
      name === 'domain' ||
      name === 'linking site' ||
      name === 'source site',
  );
  const dataStart = headerIndex >= 0 ? headerIndex + 1 : 1;

  const domains = new Set<string>();
  for (let i = dataStart; i < lines.length; i += 1) {
    const cells = splitCsvRow(lines[i] ?? '');
    const raw = domainCol >= 0 ? cells[domainCol] : cells[0] ?? '';
    const normalized = normalizeReferringDomain(raw);
    if (normalized) {
      domains.add(normalized);
    }
  }
  return [...domains].sort();
}

function splitCsvRow(line: string): string[] {
  const out: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i] ?? '';
    if (ch === '"') {
      inQuotes = !inQuotes;
      continue;
    }
    if (ch === ',' && !inQuotes) {
      out.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  out.push(current.trim());
  return out;
}

export function normalizeReferringDomain(raw: string): string | null {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed || trimmed === 'site' || trimmed === 'domain') {
    return null;
  }
  try {
    if (trimmed.includes('://')) {
      return new URL(trimmed).hostname.replace(/^www\./, '');
    }
  } catch {
    // fall through
  }
  const host = trimmed.replace(/^www\./, '').split('/')[0] ?? '';
  if (!host.includes('.') || host.includes(' ')) {
    return null;
  }
  return host;
}