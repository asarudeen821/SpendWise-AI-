import 'dotenv/config';
import { connectDb, disconnectDb, syncAllIndexes } from '../models';

async function main() {
  await connectDb();
  await syncAllIndexes();
  console.log('MongoDB indexes synced.');
}

main()
  .catch((err) => {
    console.error('Failed to sync indexes:', err?.message ?? err);
    process.exitCode = 1;
  })
  .finally(() => disconnectDb());
