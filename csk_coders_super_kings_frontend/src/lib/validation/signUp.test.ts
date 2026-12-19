import { isPersonalEmail, signUpDefaults, signUpSchema, toSignUpRequest } from './signUp';

const valid = {
  ...signUpDefaults,
  fullName: 'Rekha Arora',
  email: ' Rekha@Acme.in ',
  companyName: 'Acme Corp',
  password: 'blue-tiger-42',
  acceptTerms: true,
};

const messages = (values: object) => {
  const result = signUpSchema.safeParse(values);
  return result.success ? [] : result.error.issues.map((issue) => issue.message);
};

describe('isPersonalEmail', () => {
  it.each(['a@gmail.com', 'a@GMAIL.com', 'a@yahoo.co.in', 'a@outlook.com', 'a@rediffmail.com'])(
    'flags %s',
    (email) => expect(isPersonalEmail(email)).toBe(true),
  );

  it.each(['a@acme.in', 'a@gmail.company.com', 'not-an-email', ''])('allows %s', (email) =>
    expect(isPersonalEmail(email)).toBe(false),
  );
});

describe('signUpSchema', () => {
  it('accepts a complete form and sends India and rupees by default', () => {
    expect(toSignUpRequest(signUpSchema.parse(valid))).toEqual({
      fullName: 'Rekha Arora',
      email: 'rekha@acme.in',
      companyName: 'Acme Corp',
      password: 'blue-tiger-42',
      country: 'IN',
      currency: 'INR',
      acceptTerms: true,
    });
  });

  it('explains every missing field in plain words', () => {
    expect(messages(signUpDefaults)).toEqual([
      'Enter your full name',
      'Enter your email address',
      'Enter your company name',
      'Create a password',
      'Please agree to the terms to continue',
    ]);
  });

  it('checks the password rules from the board and the brief', () => {
    expect(messages({ ...valid, password: 'short4' })).toEqual(['Use at least 10 characters']);
    expect(messages({ ...valid, password: 'no-numbers-here' })).toEqual([
      'Add at least one number',
    ]);
    expect(messages({ ...valid, password: 'rekha@acme.in1' })).toEqual([
      "Don't use your email as your password",
    ]);
  });

  it('rejects a bad email', () => {
    expect(messages({ ...valid, email: 'rekha@' })).toEqual(['Enter a valid email address']);
  });
});
