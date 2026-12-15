import { defineConfig } from "@playwright/test";
export default defineConfig({
  testMatch: "**/*.spec.ts",
  use: {
    baseURL: "http://localhost:3210",
    launchOptions: { executablePath: process.env.CHROMIUM_PATH },
  },
  webServer: { command: "npm start -- -p 3210", url: "http://localhost:3210" },
});
