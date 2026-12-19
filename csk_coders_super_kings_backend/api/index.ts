import type { IncomingMessage, ServerResponse } from 'node:http';
import app from '../src/app';
import { connectDb } from '../src/models';

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    await connectDb();
  } catch (err) {
    res.statusCode = 503;
    res.setHeader('content-type', 'application/json');
    res.end(
      JSON.stringify({
        error: {
          code: 'DB_DOWN',
          message: err instanceof Error ? err.message : 'Database unavailable',
        },
      }),
    );
    return;
  }
  return app(req as Parameters<typeof app>[0], res as Parameters<typeof app>[1]);
}
