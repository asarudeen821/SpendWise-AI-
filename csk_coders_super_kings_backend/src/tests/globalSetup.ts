import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDb, disconnectDb, syncAllIndexes } from '../models';

/**
 * Prepares `<DB_NAME>_test` in local MongoDB: drops old test data and syncs all Mongoose indexes.
 * Refuses to touch a remote database unless ALLOW_REMOTE_TEST_DB=true.
 */
export default async function globalSetup() {
  process.env.NODE_ENV = 'test';
  const host = process.env.TEST_DB_HOST || process.env.DB_HOST || 'localhost';
  const uriHost = process.env.MONGODB_URI ? new URL(process.env.MONGODB_URI).hostname : host;
  if (!['localhost', '127.0.0.1'].includes(uriHost) && process.env.ALLOW_REMOTE_TEST_DB !== 'true') {
    throw new Error(
      `Refusing to run tests against DB_HOST=${uriHost}. Point DB_HOST/MONGODB_URI at local MongoDB ` +
        '(or set ALLOW_REMOTE_TEST_DB=true if you really mean it).',
    );
  }
  const testDb = `${process.env.DB_NAME || 'spendwise'}_test`;
  if (!/^[A-Za-z0-9_]+$/.test(testDb)) throw new Error('Unsafe DB_NAME');

  await connectDb();
  try {
    await mongoose.connection.dropDatabase();
    await syncAllIndexes();
  } finally {
    await disconnectDb();
  }
}
