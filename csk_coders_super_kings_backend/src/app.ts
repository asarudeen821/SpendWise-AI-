import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env';
import { logger } from './lib/logger';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { requestId } from './middleware/requestId';
import routes from './routes';

const app = express();
app.disable('x-powered-by');
if (env.TRUST_PROXY > 0) app.set('trust proxy', env.TRUST_PROXY);

app.use(requestId);
app.use(helmet());
const allowedOrigins = env.WEB_ORIGIN.split(',')
  .map((o) => o.trim().replace(/\/+$/, ''))
  .filter(Boolean);
app.use(
  cors({
    origin: allowedOrigins.length <= 1 ? (allowedOrigins[0] ?? false) : allowedOrigins,
    credentials: true,
  }),
); // credentials: the refresh cookie
app.use(express.json({ limit: '1mb' }));

// One line per request. Never logs headers, bodies or query strings (no secrets in logs).
app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () =>
    logger.info(
      { requestId: req.requestId, method: req.method, path: req.path, status: res.statusCode, ms: Date.now() - start, userId: req.user?.id },
      'request',
    ),
  );
  next();
});

app.use('/api', routes);
app.use(notFoundHandler);
app.use(errorHandler);

export default app;
