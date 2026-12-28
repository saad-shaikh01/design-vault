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
    "**/studio.p4.flow.ts",
    "**/studio.p5.flow.ts",
    "**/studio.p6.flow.ts",
    "**/studio.p14.flow.ts",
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
      // loopback sink started by tests/studio.p4.flow.ts: no real provider is ever configured
      STUDIO_SMTP_HOST: "127.0.0.1",
      STUDIO_SMTP_PORT: "2599",
      STUDIO_SMTP_USER: "sink",
      STUDIO_SMTP_PASS: "sink-pass",
      STUDIO_SMTP_SECURE: "false",
    },
  },
});
