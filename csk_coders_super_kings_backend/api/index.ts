import type { IncomingMessage, ServerResponse } from 'node:http';
import app from '../src/app';
import { connectDb } from '../src/models';

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  await connectDb();
  return app(req as Parameters<typeof app>[0], res as Parameters<typeof app>[1]);
}
