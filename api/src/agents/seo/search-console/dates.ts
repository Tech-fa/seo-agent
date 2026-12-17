export function formatIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function localDayKey(date: Date): string {
  return formatIsoDate(date);
}

export function addDays(date: Date, days: number): Date {
  const copy = new Date(date.getTime());
  copy.setDate(copy.getDate() + days);
  return copy;
}

export function subtractMonths(date: Date, months: number): Date {
  const copy = new Date(date.getTime());
  copy.setMonth(copy.getMonth() - months);
  return copy;
}

export function parseIsoDate(date: string): Date {
  return new Date(`${date}T00:00:00`);
}

export function computeDataThrough(now = new Date()): string {
  return formatIsoDate(addDays(now, -3));
}