import { checkPassword, usesEmail } from './passwordStrength';
import { slugify } from './slug';

describe('checkPassword', () => {
  const email = 'rekha@acme.in';

  it('is empty before typing', () => {
    expect(checkPassword('', email)).toMatchObject({ level: 'empty' });
  });

  it('is weak and says what is missing', () => {
    expect(checkPassword('abc', email)).toMatchObject({
      level: 'weak',
      missing: ['use 10+ characters', 'add a number'],
    });
    expect(checkPassword('rekha12345678', email)).toMatchObject({
      level: 'weak',
      missing: ["don't use your email"],
    });
  });

  it('is okay once every rule passes, strong when long or mixed', () => {
    expect(checkPassword('bluetiger42', email)).toMatchObject({ level: 'okay', missing: [] });
    expect(checkPassword('blue-tiger-river-42', email).level).toBe('strong');
    expect(checkPassword('Blue-Tiger42', email).level).toBe('strong');
  });

  it('only treats a real part of the email as "your email"', () => {
    expect(usesEmail('REKHA@ACME.IN', email)).toBe(true);
    expect(usesEmail('anything', '')).toBe(false);
    expect(usesEmail('al12345678', 'al@acme.in')).toBe(false); // too short a name to judge
  });
});

describe('slugify', () => {
  it.each([
    ['Acme Corp', 'acme-corp'],
    ['  Rekha  Traders & Sons ', 'rekha-traders-sons'],
    ['Café Ölstand', 'cafe-olstand'],
    ['!!!', ''],
  ])('%s → %s', (name, slug) => expect(slugify(name)).toBe(slug));
});
