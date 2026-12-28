import { defineConfig } from "@playwright/test";
import { randomUUID } from "node:crypto";
const password = (process.env.STUDIO_TEST_PASSWORD ||= randomUUID());
// shared with the test workers (they inherit the environment), so a flow can seed the same database
const port = process.env.STUDIO_E2E_PORT || "3211"; // parallel checkouts can pick another port
const dir = (process.env.STUDIO_TEST_DIR ||= "exports/test-" + randomUUID());
export default defineConfig({
  outputDir: "test-results-studio",
  testMatch: [
    "**/studio.flow.ts",
    "**/studio.leads.flow.ts",
    "**/studio.p2.flow.ts",
    "**/studio.p3.flow.ts",
    "**/studio.p4.flow.ts",
    "**/studio.p5.flow.ts",
    "**/studio.p6.flow.ts",
    "**/studio.p10.flow.ts",
  ],
  workers: 1,
  timeout: 90000,
  use: {
    baseURL: `http://localhost:${port}`,
    launchOptions: { executablePath: process.env.CHROMIUM_PATH },
  },
  webServer: {
    command: `npm start -- -p ${port}`,
    url: `http://localhost:${port}`,
    env: {
      STUDIO_DIR: dir,
      // P10: saved searches run against fixtures; no Places key and no network in tests
      STUDIO_SOURCING_PROVIDER: "mock",
      STUDIO_PASSWORD: password,
      // loopback sink started by tests/studio.p4.flow.ts: no real provider is ever configured
      STUDIO_SMTP_HOST: "127.0.0.1",
      STUDIO_SMTP_PORT: "2599",
      STUDIO_SMTP_USER: "sink",
      STUDIO_SMTP_PASS: "sink-pass",
      STUDIO_SMTP_SECURE: "false",
    },
  },
});
