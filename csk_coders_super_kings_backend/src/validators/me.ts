import { z } from 'zod';

// strictObject: anything but lastMerchantId is rejected.
export const updateMeBody = z.strictObject({ lastMerchantId: z.uuid('Invalid company id') });
export type UpdateMeInput = z.infer<typeof updateMeBody>;
