import { simplePdf } from '../lib/pdf';
import { withTenant } from '../lib/tenant';
import { ContractExtractJob } from '../models';
import { createJob, createSampleJob, runExtractJob } from '../services/contracts/extract.service';

/** A 1 x 1 PNG: the "scan" that could not be read. */
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

const ZOOM_ORDER = simplePdf('Zoom order form Z-88213', [
  'Vendor: Zoom Video Communications',
  'Product: Zoom Business',
  'Term: 1 Apr 2026 to 31 Mar 2027',
  'Licenses: 300 users',
  'Price: INR 1,950 per user per year',
  "Renews automatically unless cancelled with 60 days' prior written notice.",
]);

/**
 * "Read recently" on Read a contract with AI: the sample and a Zoom order form, read for real with the rules
 * (no AI key needed), and a scan that could not be read. Run after the Renewals seed, which names the apps
 * the readings match (Adobe Creative Cloud, Zoom Business).
 */
export async function seedContractReader(merchantId: string, userId: string) {
  const sample = await withTenant(merchantId, (db) => createSampleJob(db, userId));
  await runExtractJob(merchantId, sample, {});

  const zoom = await withTenant(merchantId, (db) =>
    createJob(db, userId, { buffer: ZOOM_ORDER, originalname: 'Zoom order form.pdf', size: ZOOM_ORDER.length, mimetype: 'application/pdf' }),
  );
  await runExtractJob(merchantId, zoom, {});

  await withTenant(merchantId, async (db) => {
    const scan = await createJob(db, userId, { buffer: TINY_PNG, originalname: 'Miro renewal scan.png', size: TINY_PNG.length, mimetype: 'image/png' });
    await db.updateOne(
      ContractExtractJob,
      { _id: scan },
      { $set: { status: 'FAILED', stage: 'OCR', page: 1, pages: 1, error: "We couldn't find any text in this image. Try a sharper photo, or enter the terms by hand." } },
    );
    // Oldest first, so the list reads: sample, Zoom, scan (newest at the top)
    const day = 24 * 3600 * 1000;
    for (const [id, daysAgo] of [[scan, 6], [zoom, 3], [sample, 1]] as const) {
      const at = new Date(Date.now() - daysAgo * day);
      await ContractExtractJob.collection.updateOne({ _id: id } as never, { $set: { createdAt: at, updatedAt: at } });
    }
  });
}
