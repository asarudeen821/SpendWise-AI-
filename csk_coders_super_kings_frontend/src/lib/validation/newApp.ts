import { z } from 'zod';

const whole = (message: string, min: number) =>
  z
    .string()
    .trim()
    .min(1, message)
    .refine((v) => /^\d+$/.test(v) && Number(v) >= min, message);

export const MAX_CONTRACT_BYTES = 10 * 1024 * 1024;

export const newAppSchema = z.object({
  name: z.string().trim().min(1, 'Enter the app name'),
  vendor: z.string().trim().min(1, 'Enter the vendor'),
  plan: z.string().trim().min(1, 'Enter the plan, e.g. Business'),
  seatsPaid: whole('Enter how many seats you pay for', 1),
  price: z
    .string()
    .trim()
    .min(1, 'Enter the price in rupees')
    .refine((v) => !Number.isNaN(Number(v)) && Number(v) > 0, 'Enter the price in rupees'),
  billingCycle: z.enum(['monthly', 'yearly']),
  renewsOn: z
    .string()
    .min(1, 'Pick the renewal date')
    .refine((v) => !Number.isNaN(Date.parse(v)), 'Pick the renewal date'),
  ownerId: z.string().min(1, 'Choose who owns this app'),
  department: z.string().min(1, 'Choose a department'),
});
export type NewAppValues = z.infer<typeof newAppSchema>;
