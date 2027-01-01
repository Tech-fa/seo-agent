import { daysIn, isHoursLine, rangesIn, timesIn } from './opening-hours';

describe('opening hours in text', () => {
  it.each([
    ['Monday, Wed and Sunday', [0, 2, 6]],
    ['Mon-Fri', [0, 1, 2, 3, 4]],
    ['Saturday to Monday', [0, 5, 6]],
    ['lundi au mercredi', [0, 1, 2]],
    ['Mo, Su', [0, 6]],
    ['we su', []],
    ['weekdays', [0, 1, 2, 3, 4]],
    ['en semaine', [0, 1, 2, 3, 4]],
    ['weekends', [5, 6]],
    ['daily', [0, 1, 2, 3, 4, 5, 6]],
  ])('finds the days in %s', (text, days) => {
    expect([...daysIn(text)].sort()).toEqual(days);
  });

  it.each([
    ['9am', [540]],
    ['12 am 12 pm', [0, 720]],
    ['09:00:00', [540]],
    ['17 h 30', [1050]],
    ['9', [540, 1260]],
    ['30 45', []],
    ['1.5', []],
  ])('finds the times in %s', (text, times) => {
    expect([...timesIn(text)]).toEqual(times);
  });

  it('finds the ends of a range', () => {
    expect(rangesIn('9am to 5pm')).toEqual(['9am', '5pm']);
    expect(rangesIn('Open 9-5')).toEqual(['9', '5']);
    expect(rangesIn('open for 5 to 10 people')).toEqual([]);
    expect(rangesIn('pages 9-5')).toEqual([]);
  });

  it.each([
    ['Open Monday 9 to 5', true],
    ['Sat 9am - 1pm', true],
    ['Hours: 9am to 5pm', true],
    ['Open 24/7', true],
    ['Our open house is on Sunday', false],
    ['Open Monday, March 3, 9am to 5pm', false],
    ['Yoga for beginners runs every Saturday from 10am to 11am', false],
  ])('%s: %s', (line, expected) => {
    expect(isHoursLine(line)).toBe(expected);
  });
});
