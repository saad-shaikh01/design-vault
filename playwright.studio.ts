import { defineConfig } from "@playwright/test";
import { randomUUID } from "node:crypto";
const password = (process.env.STUDIO_TEST_PASSWORD ||= randomUUID());
// concurrent agents or runs can pick a private port
const port = process.env.STUDIO_E2E_PORT || "3211";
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
    "**/studio.p7.flow.ts",
    "**/studio.p8.flow.ts",
    "**/studio.zp16.flow.ts",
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
      STUDIO_DIR: (process.env.STUDIO_DIR ||= "exports/test-" + randomUUID()),
      STUDIO_PASSWORD: password,
      // loopback sink started by tests/studio.p4.flow.ts: no real provider is ever configured
      STUDIO_SMTP_HOST: "127.0.0.1",
      STUDIO_SMTP_PORT: "2599",
      STUDIO_SMTP_USER: "sink",
      STUDIO_SMTP_PASS: "sink-pass",
      STUDIO_SMTP_SECURE: "false",
      // fixture secrets for the signed webhook payloads signed in tests/studio.p7.flow.ts (not real credentials)
      WHATSAPP_APP_SECRET: "e2e-whatsapp-app-secret",
      WHATSAPP_VERIFY_TOKEN: "e2e-whatsapp-verify-token",
      RESEND_WEBHOOK_SECRET: "whsec_" + Buffer.from("e2e-resend-signing-secret-0123456789").toString("base64"),
    },
  },
});
