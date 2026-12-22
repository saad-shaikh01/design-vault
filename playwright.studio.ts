import { defineConfig } from "@playwright/test";
import { randomUUID } from "node:crypto";
const password = (process.env.STUDIO_TEST_PASSWORD ||= randomUUID());
export default defineConfig({
  outputDir: "test-results-studio",
  testMatch: [
    "**/studio.flow.ts",
    "**/studio.leads.flow.ts",
    "**/studio.p2.flow.ts",
    "**/studio.p3.flow.ts",
  ],
  workers: 1,
  timeout: 90000,
  use: {
    baseURL: "http://localhost:3211",
    launchOptions: { executablePath: process.env.CHROMIUM_PATH },
  },
  webServer: {
    command: "npm start -- -p 3211",
    url: "http://localhost:3211",
    env: {
      STUDIO_DIR: "exports/test-" + randomUUID(),
      STUDIO_PASSWORD: password,
    },
  },
});
