// Exercise real Lighthouse on a self-contained fixture, without loading external websites.
import { chromium } from "playwright";
import { createServer } from "node:http";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { strict as assert } from "node:assert";
import { measure } from "../lib/studio/local-audit";
const server = createServer((_, res) => {
  res.setHeader("Content-Type", "text/html");
  res.end(
    '<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Site review</title></head><body><main><h1>Welcome</h1><p>Website for local QA.</p></main></body></html>',
  );
});
await mkdir("exports", { recursive: true });
const dir = await mkdtemp("exports/audit-test-");
try {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert(address && typeof address === "object");
  const browser = await chromium.launchPersistentContext(dir, {
    executablePath: process.env.CHROMIUM_PATH,
    args: ["--remote-debugging-port=0"],
  });
  try {
    const port = Number(
      (await readFile(join(dir, "DevToolsActivePort"), "utf8")).split("\n")[0],
    );
    for (const device of ["mobile", "desktop"] as const) {
      const result = await measure(
        "http://127.0.0.1:" + address.port,
        port,
        device,
      );
      assert(result.bytes.length > 0);
      assert(result.metrics.performance > 0);
      console.log(device, result.metrics, result.bytes.length);
    }
  } finally {
    await browser.close();
  }
} finally {
  server.close();
  await rm(dir, { recursive: true, force: true });
}
