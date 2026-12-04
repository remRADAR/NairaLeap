import { defineConfig } from "cypress";

export default defineConfig({
  e2e: {
    baseUrl: process.env.CYPRESS_BASE_URL ?? "http://localhost:8091",
    specPattern: "cypress/e2e/**/*.cy.{js,jsx,ts,tsx}",
    supportFile: "cypress/support/e2e.ts",
    defaultCommandTimeout: 10_000,
    pageLoadTimeout: 30_000,
    requestTimeout: 10_000,
    retries: {
      openMode: 0,
      runMode: 2,
    },
    video: false,
    viewportWidth: 1280,
    viewportHeight: 900,
  },
  // Exposed to the specs so they can tell a CI run (where the admin credentials are supplied
  // as repository secrets and must be present) from a local run (where they may be absent).
  env: {
    CI: Boolean(process.env.CI),
  },
});
