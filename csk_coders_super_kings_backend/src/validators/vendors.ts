import { z } from 'zod';
import { paginationQuery } from '../lib/pagination';

// strictObject: unknown keys (e.g. a merchantId in the body) are rejected, never trusted.
const name = z.string().trim().min(1, 'Name is required').max(200);
const category = z.string().trim().max(100).nullable();
const contactEmail = z.email('Enter a valid email').nullable();
const website = z
  .string()
  .trim()
  .max(200)
  .regex(/^(https?:\/\/)?[a-z0-9.-]+\.[a-z]{2,}(\/\S*)?$/i, 'Enter a website like example.com')
  .nullable();
const notes = z.string().trim().max(2000, 'Keep notes under 2,000 characters').nullable();

const accountManager = z
  .strictObject({
    name: z.string().trim().min(1, 'Name is required').max(120),
    email: z.email('Enter a valid email').max(200).nullable().optional(),
    phone: z
      .string()
      .trim()
      .max(30)
      .regex(/^[+()\d\s-]{6,30}$/, 'Enter a valid phone number')
      .nullable()
      .optional(),
  })
  .nullable();

export const createVendorBody = z.strictObject({
  name,
  category: category.optional(),
  contactEmail: contactEmail.optional(),
  website: website.optional(),
});

export const updateVendorBody = z
  .strictObject({
    name: name.optional(),
    category: category.optional(),
    contactEmail: contactEmail.optional(),
    website: website.optional(),
    accountManager: accountManager.optional(),
    notes: notes.optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'Provide at least one field to update' });

export const vendorIdParams = z.object({ id: z.uuid('Invalid vendor id') });

export const listVendorsQuery = paginationQuery.extend({
  search: z.string().trim().max(100).optional(),
  /** spend: biggest yearly spend first (the screen's order). name: A to Z. */
  sort: z.enum(['spend', 'name']).default('spend'),
});

export const mergeVendorBody = z.strictObject({ intoVendorId: z.uuid('Choose the vendor to merge into') });

export type CreateVendorInput = z.infer<typeof createVendorBody>;
export type UpdateVendorInput = z.infer<typeof updateVendorBody>;
export type ListVendorsQuery = z.infer<typeof listVendorsQuery>;
