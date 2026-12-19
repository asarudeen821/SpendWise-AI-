module.exports = {
  testEnvironment: '<rootDir>/src/tests/jestEnv.js',
  roots: ['<rootDir>/src'],
  testMatch: ['**/*.test.ts'],
  globalSetup: '<rootDir>/src/tests/globalSetup.ts',
  setupFiles: ['<rootDir>/src/tests/setupEnv.ts'],
  setupFilesAfterEnv: ['<rootDir>/src/tests/afterEnv.ts'],
  maxWorkers: 1, // tests share one database
  testTimeout: 30000, // bcrypt (cost 12, pure JS) makes sign-in heavy tests slow on busy machines
  // otplib pulls in ES-module-only packages (@scure/base, @noble/*); compile them to CommonJS for Jest.
  transform: { '^.+\\.[tj]s$': ['ts-jest', { tsconfig: { allowJs: true, esModuleInterop: true } }] },
  transformIgnorePatterns: ['/node_modules/(?!(@scure|@noble|@otplib|otplib)/)'],
};
