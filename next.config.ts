import type { NextConfig } from "next";
const config: NextConfig = {
  serverExternalPackages: ["lighthouse", "playwright", "playwright-core", "imapflow", "mailparser"],
};
export default config;
