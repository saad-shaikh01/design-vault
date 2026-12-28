import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";

/**
 * Token usage report (Track T6). Reads local Claude session logs (.jsonl),
 * read-only, and prints AGGREGATE counts only: input, output, cache read,
 * cache creation, and an estimate of tool-result size by tool (chars/4) plus
 * image counts. It never prints, stores or sends message text, file contents
 * or paths from inside the logs; it makes no network calls. Default output
 * goes to .vault-reports/ (git-ignored).
 */
export type Totals = {
  sessions: number;
  assistantMessages: number;
  input: number;
  output: number;
  cacheRead: number;
  cacheCreation: number;
  images: number;
  toolResults: Record<string, { calls: number; estTokens: number }>;
};

const emptyTotals = (): Totals => ({
  sessions: 0,
  assistantMessages: 0,
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheCreation: 0,
  images: 0,
  toolResults: {},
});

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- parsed transcript JSON, shape checked at use
const blocks = (c: unknown): any[] => (Array.isArray(c) ? c : []);

/** Size of a tool_result body without keeping it: chars of text, plus image count. */
function measure(content: unknown): { chars: number; images: number } {
  if (typeof content === "string") return { chars: content.length, images: 0 };
  let chars = 0;
  let images = 0;
  for (const b of blocks(content)) {
    if (b?.type === "text" && typeof b.text === "string") chars += b.text.length;
    else if (b?.type === "image") images += 1;
  }
  return { chars, images };
}

export function addSession(totals: Totals, jsonl: string): void {
  totals.sessions += 1;
  const toolNames = new Map<string, string>();
  // Streaming writes the same assistant message several times; keep the last per id.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- parsed transcript JSON
  const usageById = new Map<string, any>();
  let anon = 0;
  for (const line of jsonl.split(/\r?\n/)) {
    if (!line.trim()) continue;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- parsed transcript JSON
    let rec: any;
    try {
      rec = JSON.parse(line);
    } catch {
      continue;
    }
    const msg = rec?.message;
    if (!msg) continue;
    if (rec.type === "assistant") {
      for (const b of blocks(msg.content)) {
        if (b?.type === "tool_use" && typeof b.id === "string") toolNames.set(b.id, String(b.name ?? "unknown"));
      }
      if (msg.usage) usageById.set(String(msg.id ?? `anon-${anon++}`), msg.usage);
    } else if (rec.type === "user") {
      for (const b of blocks(msg.content)) {
        if (b?.type !== "tool_result") continue;
        const name = toolNames.get(String(b.tool_use_id)) ?? "unknown";
        const m = measure(b.content);
        const t = (totals.toolResults[name] ??= { calls: 0, estTokens: 0 });
        t.calls += 1;
        t.estTokens += Math.ceil(m.chars / 4);
        totals.images += m.images;
      }
    }
  }
  for (const u of usageById.values()) {
    totals.assistantMessages += 1;
    totals.input += num(u.input_tokens);
    totals.output += num(u.output_tokens);
    totals.cacheRead += num(u.cache_read_input_tokens);
    totals.cacheCreation += num(u.cache_creation_input_tokens);
  }
}

export function listLogs(path: string): string[] {
  const st = statSync(path);
  if (st.isFile()) return [path];
  const out: string[] = [];
  for (const e of readdirSync(path, { withFileTypes: true })) {
    const p = join(path, e.name);
    if (e.isDirectory()) out.push(...listLogs(p));
    else if (e.name.endsWith(".jsonl")) out.push(p);
  }
  return out.sort();
}

export function buildTotals(paths: string[]): Totals {
  const totals = emptyTotals();
  for (const p of paths) for (const f of listLogs(p)) addSession(totals, readFileSync(f, "utf8"));
  return totals;
}

const fmt = (n: number) => n.toLocaleString("en-US");

export function renderReport(t: Totals, label = "usage"): string {
  const tools = Object.entries(t.toolResults).sort((a, b) => b[1].estTokens - a[1].estTokens);
  const lines = [
    `# Token usage report: ${label}`,
    "",
    `Sessions: ${t.sessions}. Assistant messages: ${t.assistantMessages}.`,
    "",
    "| Category | Tokens |",
    "|---|---|",
    `| Input (uncached) | ${fmt(t.input)} |`,
    `| Output | ${fmt(t.output)} |`,
    `| Cache read | ${fmt(t.cacheRead)} |`,
    `| Cache creation | ${fmt(t.cacheCreation)} |`,
    `| Tool results (estimated, chars/4) | ${fmt(tools.reduce((s, [, v]) => s + v.estTokens, 0))} |`,
    `| Images in tool results (count) | ${fmt(t.images)} |`,
    "",
    "| Tool | Calls | Est. result tokens |",
    "|---|---|---|",
    ...tools.map(([n, v]) => `| ${n} | ${fmt(v.calls)} | ${fmt(v.estTokens)} |`),
    "",
    "Counts only. No message text or file contents are read into this report.",
  ];
  return lines.join("\n") + "\n";
}

/** Output tokens + cache creation + input: the cost-relevant "new" tokens. */
export const billable = (t: Totals) => t.input + t.output + t.cacheCreation;

export function compare(before: Totals, after: Totals): string {
  const b = billable(before);
  const a = billable(after);
  const ratio = b > 0 ? a / b : NaN;
  const verdict = !Number.isFinite(ratio)
    ? "no baseline"
    : ratio < 0.25
      ? "meets the target (under a quarter of baseline)"
      : "does NOT meet the target (a quarter of baseline)";
  return `Comparison (input+output+cache creation): before ${fmt(b)}, after ${fmt(a)}, ratio ${Number.isFinite(ratio) ? ratio.toFixed(2) : "n/a"}: ${verdict}.\n`;
}

function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      out: { type: "string" },
      label: { type: "string" },
      compare: { type: "string" },
    },
  });
  if (!positionals.length) {
    console.error("usage: npm run usage -- <log file or dir>... [--label <name>] [--out <file>] [--compare <baseline file or dir>]");
    process.exit(2);
  }
  const totals = buildTotals(positionals.map((p) => resolve(p)));
  let text = renderReport(totals, values.label ?? "usage");
  if (values.compare) text += "\n" + compare(buildTotals([resolve(values.compare)]), totals);
  const out = resolve(values.out ?? join(".vault-reports", `usage-${values.label ?? "report"}.md`));
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, text);
  process.stdout.write(text);
  console.log(`Written to ${out}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
