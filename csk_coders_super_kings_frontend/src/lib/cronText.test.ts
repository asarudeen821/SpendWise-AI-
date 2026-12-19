import { describeSchedule, ordinal } from './cronText';

describe('describeSchedule', () => {
  it('words the three choices in the New report dialog', () => {
    expect(describeSchedule('0 9 * * 1')).toBe('Every Monday at 9:00');
    expect(describeSchedule('0 9 1 * *')).toBe('On the 1st of each month at 9:00');
    expect(describeSchedule('0 9 1 1,4,7,10 *')).toBe(
      'On the 1st of Jan, Apr, Jul and Oct at 9:00',
    );
  });

  it('words close cousins too', () => {
    expect(describeSchedule('30 17 * * 5')).toBe('Every Friday at 17:30');
    expect(describeSchedule('0 8 * * 7')).toBe('Every Sunday at 8:00');
    expect(describeSchedule('0 9 * * *')).toBe('Every day at 9:00');
    expect(describeSchedule('15 9 22 * *')).toBe('On the 22nd of each month at 9:15');
    expect(describeSchedule('  0  9  1  *  *  ')).toBe('On the 1st of each month at 9:00');
  });

  it("falls back to the server's wording, then the cron, and never throws", () => {
    expect(describeSchedule('*/15 * * * *', 'On schedule "*/15 * * * *"')).toBe(
      'On schedule "*/15 * * * *"',
    );
    expect(describeSchedule('0 9 * * 1-5')).toBe('0 9 * * 1-5');
    expect(describeSchedule('0 9 1 * 1')).toBe('0 9 1 * 1');
    expect(describeSchedule('nonsense')).toBe('nonsense');
    expect(describeSchedule('')).toBe('');
  });

  it('uses English ordinals', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 31].map(ordinal)).toEqual([
      '1st',
      '2nd',
      '3rd',
      '4th',
      '11th',
      '12th',
      '13th',
      '21st',
      '22nd',
      '23rd',
      '31st',
    ]);
  });
});
