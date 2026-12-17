function fieldMatches(field: string, value: number): boolean {
  if (field === '*') {
    return true;
  }
  const n = Number.parseInt(field, 10);
  return !Number.isNaN(n) && n === value;
}

/** Five-field cron (minute hour day-of-month month day-of-week), local time. */
export function cronMatches(expression: string, date: Date): boolean {
  const parts = expression.trim().split(/\s+/);
  if (parts.length !== 5) {
    return false;
  }
  const [minute, hour, dayOfMonth, month, dayOfWeek] = parts;
  return (
    fieldMatches(minute, date.getMinutes()) &&
    fieldMatches(hour, date.getHours()) &&
    fieldMatches(dayOfMonth, date.getDate()) &&
    fieldMatches(month, date.getMonth() + 1) &&
    fieldMatches(dayOfWeek, date.getDay())
  );
}

export function cronRunKey(
  namespacedJobId: string,
  expression: string,
  date: Date,
): string {
  return `${namespacedJobId}:${expression}:${date.getFullYear()}-${date.getMonth()}-${date.getDate()}:${date.getHours()}:${date.getMinutes()}`;
}