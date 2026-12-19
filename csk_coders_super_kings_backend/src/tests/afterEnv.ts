// Runs before every test file, after Jest is set up.
// 1. Connects Mongoose for integration suites cleanly.
// 2. Clears AI provider cooldowns between tests.
import { clearCooldowns } from '../lib/ai/cooldown';
import { connectDb } from '../models';

const testPath = expect.getState().testPath ?? '';
const isPureUnit = /\.unit\.test\.ts$|[\\/](lib|ai|aiGaps)\.test\.ts$/.test(testPath);

beforeAll(async () => {
  if (!isPureUnit) await connectDb();
});

beforeEach(() => clearCooldowns());
