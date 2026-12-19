import { z } from 'zod';

export const signInSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, 'Enter your email address')
    .pipe(z.email('Enter a valid email address')),
  password: z.string().min(1, 'Enter your password'),
  remember: z.boolean(),
});

export type SignInValues = z.infer<typeof signInSchema>;

/** Design board: "Keep me signed in on this device" starts ticked. */
export const signInDefaults: SignInValues = {
  email: '',
  password: '',
  remember: true,
};
