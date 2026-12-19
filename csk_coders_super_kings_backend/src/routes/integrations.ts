import { Router } from 'express';
import * as c from '../controllers/integrations.controller';
import * as onboarding from '../controllers/onboarding.controller';
import { auth } from '../middleware/auth';
import { importFile } from '../middleware/upload';
import { requireRole } from '../middleware/requireRole';
import { tenant } from '../middleware/tenant';
import { validate } from '../middleware/validate';
import { connectBody, importKindParams, integrationKeyParams, oauthProviderParams } from '../validators/integrations';
import { commitImportBody, csvBody, importIdParams, templateKindParams } from '../validators/onboarding';

// requestId -> auth -> tenant -> requireRole -> validate -> handler
const scoped = () => Router().use(auth, tenant);

const everyone = requireRole('OWNER', 'ADMIN', 'APP_OWNER', 'FINANCE', 'PROCUREMENT', 'VIEWER');
const admins = requireRole('OWNER', 'ADMIN');

/** /api/integrations/oauth/:provider/callback: opened by the browser after the provider's page, so no Bearer token. */
export const integrationOAuthRoutes = Router();
integrationOAuthRoutes.get('/:provider/callback', validate({ params: oauthProviderParams }), c.oauthCallback);

/** /api/integrations */
export const integrationRoutes = scoped();
integrationRoutes.get('/', everyone, c.list);
integrationRoutes.post('/:key/connect', admins, validate({ params: integrationKeyParams, body: connectBody }), c.connect);
integrationRoutes.post('/:key/sync', admins, validate({ params: integrationKeyParams }), c.sync);
integrationRoutes.post('/:key/disconnect', admins, validate({ params: integrationKeyParams }), c.disconnect);

/** /api/data-checks */
export const dataCheckRoutes = scoped();
dataCheckRoutes.get('/', everyone, c.dataChecks);

/** /api/imports: check a CSV or Excel file, then save what was shown. */
export const importRoutes = scoped();
importRoutes.get('/template', admins, onboarding.template);
importRoutes.post('/preview', admins, validate({ body: csvBody }), onboarding.previewImport);
importRoutes.post('/apps', admins, validate({ body: csvBody }), onboarding.importApps);
importRoutes.get('/templates/:kind', admins, validate({ params: templateKindParams }), onboarding.templateByKind);
importRoutes.post('/:id/commit', admins, validate({ params: importIdParams, body: commitImportBody }), c.commit);
importRoutes.post('/:kind', admins, importFile, validate({ params: importKindParams }), c.upload);
