import { Router } from 'express';
import * as c from '../controllers/help.controller';
import { auth } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { articleSlugParams, listArticlesQuery } from '../validators/help';

// Signed-in users; no company needed (help is the same for every company).
const router = Router();
router.use(auth);

router.get('/articles', validate({ query: listArticlesQuery }), c.list);
router.get('/articles/:slug', validate({ params: articleSlugParams }), c.get);

export default router;
