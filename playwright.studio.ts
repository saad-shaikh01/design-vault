import { defineConfig } from "@playwright/test";
import { randomUUID } from "node:crypto";
// One config for every Studio V3 phase. Parallel checkouts pick their own port with STUDIO_E2E_PORT.
const password = (process.env.STUDIO_TEST_PASSWORD ||= randomUUID());
const port = process.env.STUDIO_E2E_PORT || "3211";
// shared with the test workers (they inherit the environment), so a flow can seed the same database.
// STUDIO_TEST_DIR (P10) and STUDIO_DIR (P16/P17 flows) are the same folder.
const dir = (process.env.STUDIO_TEST_DIR ||= process.env.STUDIO_DIR || "exports/test-" + randomUUID());
process.env.STUDIO_DIR = dir;
export default defineConfig({
  outputDir: "test-results-studio",
  // Playwright runs files alphabetically, so flow files are zero-padded (p02 ... p18) and run in phase order. They share one server
  // and database, so a later phase may leave data behind (P12 alerts, P17 erased people): keep flows self-contained.
  // tests/studio-e2e-config.test.ts fails when a flow file is missing here
  testMatch: [
    "**/studio.flow.ts",
    "**/studio.leads.flow.ts",
    "**/studio.p02.flow.ts",
    "**/studio.p03.flow.ts",
    "**/studio.p04.flow.ts",
    "**/studio.p05.flow.ts",
    "**/studio.p06.flow.ts",
    "**/studio.p07.flow.ts",
    "**/studio.p08.flow.ts",
    "**/studio.p09.flow.ts",
    "**/studio.p10.flow.ts",
    "**/studio.p11.flow.ts",
    "**/studio.p12.flow.ts",
    "**/studio.p13.flow.ts",
    "**/studio.p14.flow.ts",
    "**/studio.p15.flow.ts",
    "**/studio.p16.flow.ts",
    "**/studio.p17.flow.ts",
    "**/studio.p18.flow.ts",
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
      STUDIO_PASSWORD: password,
      STUDIO_TRUST_PROXY: "1",
      // every adapter stays on Mock: no real provider, key or network target is configured anywhere in this suite
      // P10: saved searches run against fixtures; no Places key and no network in tests
      STUDIO_SOURCING_PROVIDER: "mock",
      // P18: the webhook sink in tests/studio.p18.flow.ts listens on loopback, so private targets are switched on for this suite only
      STUDIO_WEBHOOK_ALLOW_PRIVATE: "1",
      // loopback sink started by tests/studio.p04.flow.ts
      STUDIO_SMTP_HOST: "127.0.0.1",
      STUDIO_SMTP_PORT: "2599",
      STUDIO_SMTP_USER: "sink",
      STUDIO_SMTP_PASS: "sink-pass",
      STUDIO_SMTP_SECURE: "false",
      // fixture secrets for the signed webhook payloads signed in tests/studio.p07.flow.ts (not real credentials)
      WHATSAPP_APP_SECRET: "e2e-whatsapp-app-secret",
      WHATSAPP_VERIFY_TOKEN: "e2e-whatsapp-verify-token",
      RESEND_WEBHOOK_SECRET: "whsec_" + Buffer.from("e2e-resend-signing-secret-0123456789").toString("base64"),
      // P13: recorded fake model provider (lib/studio/assist/fake.ts); the key is a placeholder
      STUDIO_ASSIST_FAKE: "1",
      OPENAI_API_KEY: "e2e-fake-key-not-real",
      STUDIO_RATES: JSON.stringify({ openai: { inputPerMillion: 1, outputPerMillion: 2 } }),
    },
  },
});
