import { lookup } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import ipaddr from "ipaddr.js";

/** Result of one HTTP GET. `body` is text (decoded as UTF-8) and never larger than `maxBytes`. */
export type Fetched = {
  status: number;
  url: string;
  headers: Record<string, string>;
  body: string;
  bytes: number;
  ms: number;
};
export type FetchOptions = {
  maxBytes?: number;
  timeoutMs?: number;
  /** only these hostnames (or subdomains of them) may be contacted, redirects included */
  allowHosts?: string[];
  accept?: string;
};
/** Injectable transport: tests pass fixtures, production uses safeFetch. */
export type Fetcher = (url: string, options?: FetchOptions) => Promise<Fetched>;

export const userAgent = "DesignVaultStudio/1.0 (lead research; respects robots.txt)";
const publicV4 = (a: string) => ipaddr.IPv4.isValidFourPartDecimal(a) && ipaddr.IPv4.parse(a).range() === "unicast";

/** Public http(s) URL on a standard port without credentials, else throws. */
export function checkUrl(raw: string, allowHosts?: string[]) {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw Error("That is not a valid web address");
  }
  if (!/^https?:$/.test(u.protocol)) throw Error("Only http and https addresses can be read");
  if (u.username || u.password) throw Error("Addresses with credentials are not allowed");
  if (u.port && !["80", "443"].includes(u.port)) throw Error("Only standard web ports are allowed");
  if (/^\d+\.\d+\.\d+\.\d+$/.test(u.hostname) ? !publicV4(u.hostname) : /^\[|:/.test(u.hostname) || u.hostname === "localhost" || !u.hostname.includes("."))
    throw Error("Only public websites can be read");
  if (allowHosts && !allowHosts.some((h) => u.hostname === h || u.hostname.endsWith("." + h)))
    throw Error("That address is outside the allowed hosts");
  return u;
}

async function resolvePublic(host: string) {
  if (publicV4(host)) return host;
  const found = await lookup(host, { family: 4, all: true });
  if (!found.length || found.some((r) => !publicV4(r.address))) throw Error("Only public websites can be read");
  return found[0].address;
}

function once(u: URL, address: string, o: Required<Pick<FetchOptions, "maxBytes" | "timeoutMs" | "accept">>): Promise<Fetched> {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const lib = u.protocol === "https:" ? https : http;
    // connect to the address that was just checked, so DNS cannot change between check and connection
    const req = lib.request(
      {
        host: address,
        port: u.port || (u.protocol === "https:" ? 443 : 80),
        path: u.pathname + u.search,
        method: "GET",
        servername: u.hostname,
        headers: { Host: u.host, "User-Agent": userAgent, Accept: o.accept, "Accept-Encoding": "identity", Connection: "close" },
        timeout: o.timeoutMs,
      },
      (res) => {
        const parts: Buffer[] = [];
        let n = 0;
        res.on("data", (c: Buffer) => {
          n += c.length;
          if (n > o.maxBytes) return void req.destroy(Error("Page is too large"));
          parts.push(c);
        });
        res.on("end", () =>
          resolve({
            status: res.statusCode ?? 0,
            url: u.href,
            headers: Object.fromEntries(Object.entries(res.headers).map(([k, v]) => [k, String(v)])),
            body: Buffer.concat(parts).toString("utf8"),
            bytes: n,
            ms: Date.now() - started,
          }),
        );
        res.on("error", reject);
      },
    );
    req.on("timeout", () => req.destroy(Error("The site took too long to answer")));
    req.on("error", reject);
    req.end();
  });
}

/** SSRF-safe GET: public IPv4 only (re-checked on every redirect), standard ports, size and time limits. */
export const safeFetch: Fetcher = async (raw, options = {}) => {
  const o = { maxBytes: options.maxBytes ?? 1_500_000, timeoutMs: options.timeoutMs ?? 10_000, accept: options.accept ?? "text/html,application/xhtml+xml" };
  let url = checkUrl(raw, options.allowHosts);
  for (let hop = 0; hop < 5; hop++) {
    const res = await once(url, await resolvePublic(url.hostname), o);
    const next = res.headers.location;
    if (res.status >= 300 && res.status < 400 && next) {
      url = checkUrl(new URL(next, url).href, options.allowHosts);
      continue;
    }
    return res;
  }
  throw Error("Too many redirects");
};
