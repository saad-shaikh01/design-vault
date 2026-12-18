import type { NextConfig } from "next";
const config: NextConfig = {
  serverExternalPackages: ["lighthouse", "playwright", "playwright-core"],
};
export default config;
