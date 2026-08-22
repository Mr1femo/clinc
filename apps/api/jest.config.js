/** @type {import('jest').Config} */
module.exports = {
  moduleFileExtensions: ["js", "json", "ts"],
  rootDir: ".",
  testRegex: ".*\\.spec\\.ts$",
  transform: { "^.+\\.ts$": "ts-jest" },
  testEnvironment: "node",
  setupFiles: ["<rootDir>/test/setup.ts"],
  testTimeout: 60000,
  // Do not forceExit — outbox poller is disabled in NODE_ENV=test; suites must close cleanly.
};
