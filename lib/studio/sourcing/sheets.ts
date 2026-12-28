import { parseCsv, type Table } from "./csv";
import { safeFetch, type Fetcher } from "./safe-fetch";

/**
 * Google Sheets are read through the owner's own "export as CSV" link only, no API or login.
 * Accepts the sheet's address bar URL, a /pub?output=csv link or a /export?format=csv link.
 */
export function sheetCsvUrl(input: string) {
  let u: URL;
  try {
    u = new URL(input.trim());
  } catch {
    throw Error("Paste the Google Sheets link");
  }
  if (u.protocol !== "https:" || u.hostname !== "docs.google.com") throw Error("Only docs.google.com spreadsheet links are accepted");
  const m = /^\/spreadsheets\/d\/(e\/)?([\w-]{10,200})/.exec(u.pathname);
  if (!m) throw Error("That is not a Google Sheets link");
  const gid = u.searchParams.get("gid") ?? /gid=(\d+)/.exec(u.hash)?.[1] ?? "";
  if (m[1]) return `https://docs.google.com/spreadsheets/d/e/${m[2]}/pub?output=csv${gid ? "&gid=" + gid : ""}`;
  return `https://docs.google.com/spreadsheets/d/${m[2]}/export?format=csv${gid && /^\d+$/.test(gid) ? "&gid=" + gid : ""}`;
}

export async function fetchSheet(link: string, fetch: Fetcher = safeFetch): Promise<Table> {
  const url = sheetCsvUrl(link);
  const r = await fetch(url, {
    maxBytes: 5_000_000,
    timeoutMs: 20_000,
    accept: "text/csv",
    allowHosts: ["docs.google.com", "googleusercontent.com"],
  });
  if (r.status !== 200 || /text\/html/i.test(r.headers["content-type"] ?? "") || /^\s*<(!doctype|html)/i.test(r.body))
    throw Error("Google did not return a CSV. Share the sheet as “Anyone with the link can view”, or use File → Download → CSV.");
  return parseCsv(r.body);
}
