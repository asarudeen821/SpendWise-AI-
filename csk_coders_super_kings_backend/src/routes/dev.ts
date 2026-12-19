import { Router } from 'express';
import { z } from 'zod';
import { notFound } from '../lib/errors';
import { devOutbox } from '../lib/mailer';
import { validate } from '../middleware/validate';

/**
 * DEVELOPMENT ONLY. Mounted in routes/index.ts only when NODE_ENV=development, so every other
 * environment answers 404 for /api/dev/*. The sign-up code is stored hashed, so it is read from the
 * in-memory copy of the mail the server "sent" (lost on restart).
 */
const router = Router();

const query = z.object({ email: z.string().trim().toLowerCase().email() });

// GET /api/dev/otp?email=a@b.com -> { email, code } (the newest code)
router.get('/otp', validate({ query }), (req, res) => {
  const { email } = req.valid.query as z.infer<typeof query>;
  for (let i = devOutbox.length - 1; i >= 0; i--) {
    const m = devOutbox[i];
    if (m.to.toLowerCase() !== email || m.subject !== 'Your SpendWise verification code') continue;
    const code = /verification code is (\d{6})/.exec(m.text)?.[1];
    if (code) return res.json({ email, code });
  }
  throw notFound('No verification code was sent to this email since the server started');
});

export default router;
