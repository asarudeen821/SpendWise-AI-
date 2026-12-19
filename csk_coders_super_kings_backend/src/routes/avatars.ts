import { Router } from 'express';
import { z } from 'zod';
import * as c from '../controllers/profile.controller';
import { validate } from '../middleware/validate';

// PUBLIC on purpose: <img src> can't send a Bearer token. The id is a random uuid that changes on
// every upload, so a URL can't be guessed and an old one stops working.
const router = Router();

router.get('/:id.webp', validate({ params: z.object({ id: z.uuid('Invalid avatar') }) }), c.avatarImage);

export default router;
