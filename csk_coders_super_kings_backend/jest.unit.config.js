// DB-free unit tests only: npx jest -c jest.unit.config.js
const base = require('./jest.config.js');
module.exports = { ...base, globalSetup: undefined, setupFilesAfterEnv: [], testMatch: ['**/*.unit.test.ts'] };
