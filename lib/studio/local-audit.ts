import { lookup } from "node:dns/promises";
import { createServer } from "node:http";
import { connect, type Socket } from "node:net";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import ipaddr from "ipaddr.js";
import { chromium } from "playwright";
import { reserve } from "./usage";
import { image, summarize, type Report } from "./audit";

export function allowedAddress(address: string) {
  return (
    ipaddr.IPv4.isValidFourPartDecimal(address) &&
    ipaddr.IPv4.parse(address).range() === "unicast"
  );
}
async function resolvePublic(host: string) {
  const results = await lookup(host, { family: 4, all: true });
  if (!results.length || results.some((r) => !allowedAddress(r.address)))
    throw Error("Only public IPv4 websites can be audited");
  return results[0].address;
}
// Check and pin each destination at connection time, including redirects and subresources.
export async function publicProxy() {
  const sockets = new Set<Socket>();
  const server = createServer((_, res) => {
    res.writeHead(403).end();
  });
  server.on("connection", (s) => {
    sockets.add(s);
    s.on("close", () => sockets.delete(s));
    s.on("error", () => s.destroy());
  });
  server.on("connect", async (req, client, head) => {
    const target = /^([a-z0-9.-]+):443$/i.exec(req.url || "");
    if (!target) {
      client.destroy();
      return;
    }
    try {
      const address = await resolvePublic(target[1]);
      if (client.destroyed) return;
      const remote = connect({ host: address, port: 443, timeout: 20000 });
      remote.on("error", () => client.destroy());
      remote.on("timeout", () => remote.destroy());
      remote.on("close", () => client.destroy());
      client.on("close", () => remote.destroy());
      remote.on("connect", () => {
        client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
        if (head.length) remote.write(head);
        client.pipe(remote).pipe(client);
      });
    } catch {
      client.destroy();
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string")
    throw Error("Audit network unavailable");
  return {
    url: "http://127.0.0.1:" + address.port,
    close() {
      server.close();
      for (const s of sockets) s.destroy();
    },
  };
}
export async function measure(
  url: string,
  port: number,
  device: "mobile" | "desktop",
) {
  const { default: lighthouse, desktopConfig } = await import("lighthouse");
  const result = await lighthouse(
    url,
    {
      port,
      hostname: "127.0.0.1",
      logLevel: "error",
      output: "json",
      onlyCategories: ["performance", "accessibility", "seo"],
      maxWaitForLoad: 30000,
    },
    device === "desktop" ? desktopConfig : undefined,
  );
  const report = result?.lhr as unknown as Report | undefined;
  if (!report || report.runtimeError)
    throw Error(
      "Lighthouse could not measure this site. Check public HTTPS access.",
    );
  const data = report.audits["final-screenshot"]?.details?.data;
  if (!data) throw Error("Lighthouse could not capture this page");
  const bytes = await image(Buffer.from(data.split(",")[1], "base64"));
  return { ...summarize(report, device), bytes, device };
}
let running = false;
export async function localReports(input: string) {
  const url = new URL(input);
  if (url.protocol !== "https:" || url.port || url.username || url.password)
    throw Error(
      "Local audits require a public HTTPS URL on the standard port.",
    );
  await resolvePublic(url.hostname);
  if (running) throw Error("A local audit is running. Wait for it to finish.");
  running = true;
  try {
    const done = reserve("lighthouse", 2);
    const dir = await mkdtemp(join(tmpdir(), "studio-audit-"));
    try {
      const proxy = await publicProxy();
      try {
        const context = await chromium
          .launchPersistentContext(dir, {
            chromiumSandbox: true,
            executablePath: process.env.CHROMIUM_PATH,
            proxy: { server: proxy.url },
            acceptDownloads: false,
            args: [
              "--remote-debugging-port=0",
              "--disable-quic",
              "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
              "--proxy-bypass-list=<-loopback>",
            ],
          })
          .catch(() => {
            throw Error(
              "Local audit needs installed Chromium with OS sandbox support. Check CHROMIUM_PATH or use PageSpeed.",
            );
          });
        const timer = setTimeout(
          () => void context.close().catch(() => {}),
          150000,
        );
        try {
          const port = Number(
            (await readFile(join(dir, "DevToolsActivePort"), "utf8")).split(
              "\n",
            )[0],
          );
          if (!Number.isInteger(port) || port < 1)
            throw Error("Chromium debugging unavailable");
          const mobile = await measure(url.href, port, "mobile");
          done();
          const desktop = await measure(url.href, port, "desktop");
          done();
          return [mobile, desktop];
        } finally {
          clearTimeout(timer);
          await context.close();
        }
      } finally {
        proxy.close();
      }
    } finally {
      await rm(dir, { recursive: true, force: true, maxRetries: 3 });
    }
  } finally {
    running = false;
  }
}
