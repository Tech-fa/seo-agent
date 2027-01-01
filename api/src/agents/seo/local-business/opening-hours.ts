const DAY_WORD =
  /\b(?:(mo(?:n(?:day)?s?)?|lundi)|(tu(?:e(?:s(?:day)?s?)?)?|mardi)|(we(?:d(?:nesday)?s?)?|mercredi)|(th(?:u(?:rs?(?:day)?s?)?)?|jeudi)|(fr(?:i(?:day)?s?)?|vendredi)|(sa(?:t(?:urday)?s?)?|samedi)|(su(?:n(?:day)?s?)?|dimanche))\b/gi;
const EVERY_DAY = /\b(daily|every ?day|7 days|24\/7|tous les jours)\b/i;
const WEEKDAYS = /\b(weekdays|en semaine)\b/i;
const WEEKEND = /\b(weekends?|fin de semaine)\b/i;

/** Days named in a text, Monday as 0; `Mon-Fri` includes those between. */
export function daysIn(text: string): Set<number> {
  const found = [...text.matchAll(DAY_WORD)]
    // "we" and "su" are words; "We" and "Su" are days.
    .filter((match) => match[0].length > 2 || /^[A-Z]/.test(match[0]))
    .map((match) => ({
      day: match.slice(1).findIndex(Boolean),
      start: match.index,
      end: match.index + match[0].length,
    }));
  const days = new Set(found.map(({ day }) => day));
  found.slice(1).forEach((next, i) => {
    const first = found[i]!;
    const between = text.slice(first.end, next.start);
    if (/^[^\w\n]*(-|–|—|to|through|thru|until|à|au)[^\w\n]*$/i.test(between)) {
      for (let day = first.day; day !== next.day; day = (day + 1) % 7) {
        days.add(day);
      }
    }
  });
  if (EVERY_DAY.test(text)) {
    [0, 1, 2, 3, 4, 5, 6].forEach((day) => days.add(day));
  }
  if (WEEKDAYS.test(text)) {
    [0, 1, 2, 3, 4].forEach((day) => days.add(day));
  }
  if (WEEKEND.test(text)) {
    [5, 6].forEach((day) => days.add(day));
  }
  return days;
}

const CLOCK =
  /(?<![\w.:])(\d{1,2})(?!\d|\.\d)(?:(?::|\s?h\s?)(\d{2})(?::\d{2})?|\s?h\b)?\s*(?:([ap])\.?m\b\.?)?(?!\w)/gi;

/**
 * Clock times in minutes: `9am`, `9:00 AM`, `09:00:00`, `9 h 30`. A time that
 * leaves out the half of the day, as in `9-5`, stands for both.
 */
export function timesIn(text: string): Set<number> {
  const times = new Set<number>();
  for (const [whole, hour, minute, half] of text.matchAll(CLOCK)) {
    if (Number(hour) > 24) {
      continue;
    }
    let hours = Number(hour) % 24;
    if (half) {
      hours = (hours % 12) + (half.toLowerCase() === 'p' ? 12 : 0);
    }
    const at = hours * 60 + Number(minute ?? 0);
    times.add(at);
    if (!half && hours < 12 && (/^\d+\s*$/.test(whole) || !/^0/.test(hour!))) {
      times.add(at + 12 * 60);
    }
  }
  return times;
}

const TIME = '\\d{1,2}(?::\\d{2}|\\s?h(?:\\s?\\d{2})?\\b)?\\s*(?:[ap]\\.?m\\b\\.?)?';
const RANGE = new RegExp(
  `(?<![\\w.:$-])(${TIME})\\s*(?:-|–|—|to|until|till|à)\\s*(${TIME})(?![\\w%])`,
  'gi',
);
const DAY_NAME =
  /\b([Mm]on|[Tt]ues|[Ww]ednes|[Tt]hurs|[Ff]ri|[Ss]atur|[Ss]un)days?\b|\b(Mon?|Tues?|Wed?|Thu?r?s?|Fri?|Sat?|Sun?|MON|TUE|WED|THU|FRI|SAT|SUN)\b|\b([Ll]undi|[Mm]ardi|[Mm]ercredi|[Jj]eudi|[Vv]endredi|[Ss]amedi|[Dd]imanche)s?\b|\b([Dd]aily|[Ee]very ?day|[Ww]eekdays|[Ww]eekends|[Tt]ous les jours)\b/g;
const DATE =
  /\b(january|february|march|april|may|june|july|august|september|october|november|december) \d|\b\d{1,2} (janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre)\b/i;
const OPEN = /\b(open|hours|ouvert|heures)\b/i;
export const ALL_DAY = /24\/7|\b24 hours a day|\bopen 24 hours/i;

/** The start and end of each range of hours: `9am to 5:30pm`. */
export function rangesIn(text: string): string[] {
  return [...text.matchAll(RANGE)]
    .filter(
      ({ 0: range, index }) =>
        /[ap]\.?m\b|:\d{2}|\d ?h\b/i.test(range) ||
        // "open 9 to 5", but not "open for 5 to 10 people"
        (OPEN.test(text) && !/^\s*[a-z]/i.test(text.slice(index + range.length))),
    )
    .flatMap(([, from, to]) => [from!, to!]);
}

/** Next to days and times a line of opening hours holds few other words. */
function isMostlyDaysAndTimes(line: string): boolean {
  const others = line
    .replace(DAY_NAME, ' ')
    .replace(new RegExp(TIME, 'gi'), ' ')
    .replace(/\b(to|through|until|and|from|closed|au|du|et|de|ferm[ée])\b/gi, ' ')
    .match(/\p{L}{2,}/gu);
  return (others ?? []).length <= 2;
}

/** A line that tells visitors when the business is open, and not when an event is. */
export function isHoursLine(line: string): boolean {
  if (line.length > 400 || DATE.test(line)) {
    return false;
  }
  const isOpen = OPEN.test(line);
  if (isOpen && ALL_DAY.test(line)) {
    return true;
  }
  return (
    ((line.search(DAY_NAME) >= 0 && (isOpen || isMostlyDaysAndTimes(line))) ||
      /^\s*(\w+ )?hours\s*:/i.test(line)) &&
    rangesIn(line).length > 0
  );
}
