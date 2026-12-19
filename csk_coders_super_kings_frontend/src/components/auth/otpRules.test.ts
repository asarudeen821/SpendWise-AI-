import { insertDigits, removeDigit, typedText } from './otpRules';

describe('insertDigits', () => {
  it('types into the next box', () => {
    expect(insertDigits('48', 2, '2', 6)).toEqual({ value: '482', focus: 3 });
  });

  it('replaces just the box being typed in', () => {
    expect(insertDigits('4829', 1, '7', 6)).toEqual({ value: '4729', focus: 2 });
  });

  it('ignores non-digits', () => {
    expect(insertDigits('48', 2, 'a', 6)).toEqual({ value: '48', focus: 2 });
  });

  it('a full pasted code fills from the first box, wherever it was pasted', () => {
    expect(insertDigits('11', 4, '482 913', 6)).toEqual({ value: '482913', focus: 5 });
  });

  it('a partial paste fills from the box it was pasted into', () => {
    expect(insertDigits('48', 2, '29', 6)).toEqual({ value: '4829', focus: 4 });
  });

  it('never goes past 6 digits', () => {
    expect(insertDigits('', 0, '1234567890', 6).value).toBe('123456');
  });

  it('typing in an empty box beyond the end lands in the first empty one', () => {
    expect(insertDigits('48', 5, '2', 6)).toEqual({ value: '482', focus: 3 });
  });
});

describe('removeDigit', () => {
  it('clears a filled box and keeps focus there', () => {
    expect(removeDigit('482', 1)).toEqual({ value: '42', focus: 1 });
  });

  it('on an empty box clears the previous one and moves back', () => {
    expect(removeDigit('482', 3)).toEqual({ value: '48', focus: 2 });
  });

  it('does nothing on the first empty box', () => {
    expect(removeDigit('', 0)).toEqual({ value: '', focus: 0 });
  });
});

describe('typedText', () => {
  it('finds the new character whichever side of the old one the caret was', () => {
    expect(typedText('47', '4')).toBe('7');
    expect(typedText('74', '4')).toBe('7');
    expect(typedText('7', '')).toBe('7');
  });
});
