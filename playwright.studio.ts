import { defineConfig } from "@playwright/test";
import { randomUUID } from "node:crypto";
const port = Number(process.env.STUDIO_E2E_PORT || 3211);
const password = (process.env.STUDIO_TEST_PASSWORD ||= randomUUID());
// several agents may run this suite at once: pick a private port with STUDIO_E2E_PORT (default 3211)
// concurrent agents or runs can pick a private port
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
    "**/studio.p9.flow.ts",
    "**/studio.p18.flow.ts",
    "**/studio.p12.flow.ts",
    "**/studio.p13.flow.ts",
    "**/studio.zp16.flow.ts",
    "**/studio.p17.flow.ts",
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
      STUDIO_TRUST_PROXY: "1",
      // P18: the webhook sink in tests/studio.p18.flow.ts listens on loopback, so private targets are switched on for this suite only
      STUDIO_WEBHOOK_ALLOW_PRIVATE: "1",
      // loopback sink started by tests/studio.p4.flow.ts: no real provider is ever configured
      STUDIO_SMTP_HOST: "127.0.0.1",
      STUDIO_SMTP_PORT: "2599",
      STUDIO_SMTP_USER: "sink",
      STUDIO_SMTP_PASS: "sink-pass",
      STUDIO_SMTP_SECURE: "false",
      // fixture secrets for the signed webhook payloads signed in tests/studio.p7.flow.ts (not real credentials)
      WHATSAPP_APP_SECRET: "e2e-whatsapp-app-secret",
      WHATSAPP_VERIFY_TOKEN: "e2e-whatsapp-verify-token",
      // recorded fake model provider (lib/studio/assist/fake.ts): no real provider is ever called
      STUDIO_ASSIST_FAKE: "1",
      OPENAI_API_KEY: "e2e-fake-key-not-real",
      STUDIO_RATES: JSON.stringify({ openai: { inputPerMillion: 1, outputPerMillion: 2 } }),
      RESEND_WEBHOOK_SECRET: "whsec_" + Buffer.from("e2e-resend-signing-secret-0123456789").toString("base64"),
    },
  },
});
