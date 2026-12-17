import { reserve } from "./usage";
import sharp from "sharp";
import { type Audit, today } from "./model";
import { asset } from "./store";
export async function image(bytes: Uint8Array) {
  if (!bytes.length || bytes.length > 4_000_000)
    throw Error("Use an image up to 4 MB");
  try {
    return await sharp(bytes, { limitInputPixels: 24e6 })
      .resize({
        width: 1600,
        height: 2000,
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp()
      .toBuffer();
  } catch {
    throw Error("Use a valid PNG, JPEG or WebP");
  }
}
export type Report = {
  categories: Record<string, { score: number }>;
  audits: Record<
    string,
    {
      title: string;
      score: number | null;
      displayValue?: string;
      details?: { data?: string };
    }
  >;
  runtimeError?: { message: string };
};
export function summarize(r: Report, device: string) {
  const metric = (k: string) => Math.round(r.categories[k].score * 100);
  const metrics = {
    device,
    performance: metric("performance"),
    seo: metric("seo"),
    accessibility: metric("accessibility"),
    lcp: r.audits["largest-contentful-paint"]?.displayValue || "—",
  };
  const findings = [
    "viewport",
    "color-contrast",
    "image-alt",
    "meta-description",
    "link-name",
    "document-title",
    "largest-contentful-paint",
    "layout-shifts",
    "tap-targets",
  ].flatMap((id) => {
    const a = r.audits[id];
    return a && a.score !== null && a.score < 0.9
      ? [
          device +
            " · " +
            a.title +
            (a.displayValue ? " (" + a.displayValue + ")" : ""),
        ]
      : [];
  });
  return { metrics, findings };
}
async function inspect(url: string, device: string) {
  const q = new URLSearchParams({ url, strategy: device });
  for (const category of ["performance", "accessibility", "seo"])
    q.append("category", category);
  if (process.env.PAGESPEED_KEY) q.set("key", process.env.PAGESPEED_KEY);
  const res = await fetch(
    "https://www.googleapis.com/pagespeedonline/v5/runPagespeed?" + q,
    { signal: AbortSignal.timeout(90000), cache: "no-store" },
  );
  if (!res.ok)
    throw Error(
      "PageSpeed returned " +
        res.status +
        ". Check the URL and quota or add manual evidence.",
    );
  const { lighthouseResult: r } = (await res.json()) as {
    lighthouseResult: Report;
  };
  if (!r || r.runtimeError)
    throw Error("PageSpeed could not load this website");
  const data = r.audits["final-screenshot"]?.details?.data;
  const bytes = data
    ? await image(Buffer.from(data.split(",")[1], "base64"))
    : null;
  return { ...summarize(r, device), bytes, device };
}
export async function audit(
  id: string,
  url: string,
  local = false,
): Promise<Audit> {
  if (!url) throw Error("Enter a verified website first");
  const reports = local
    ? await (await import("./local-audit")).localReports(url)
    : await pageSpeed(url);
  const images: Record<string, string> = {};
  for (const r of reports) if (r.bytes) images[r.device] = asset(id, r.bytes);
  return {
    url,
    date: today(),
    metrics: reports.map((r) => r.metrics),
    findings: reports.flatMap((r) => r.findings),
    images,
  };
}

async function pageSpeed(url: string) {
  const done = reserve("pagespeed", 2);
  return Promise.all(
    ["mobile", "desktop"].map(async (device) => {
      const result = await inspect(url, device);
      done();
      return result;
    }),
  );
}
