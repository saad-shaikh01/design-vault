import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { checkTemplate } from "./conform";
import { findTemplate, tokensRun, type Opts } from "./extract";

/**
 * Quality gate (docs/PRODUCTION-MODES.md, "Quality gate"). It wraps the checks
 * in AGENTS.md and docs/QUALITY-CHECKLIST.md and summarises them: one pass,
 * fail or skip per check on stdout (at most 30 lines), full detail in
 * <out>/<id>/gate-report.json. It never writes into a template and never
 * weakens a check: a check that cannot run is "skip" (not verified), never "pass".
 */
export type Status = "pass" | "fail" | "skip";
export type StepResult = { status: Status; items: string[]; note?: string };
export type Step = { name: string; run: () => Promise<StepResult> | StepResult };
export type Mode = "full" | "lite";

export const WIDTHS: Record<Mode, number[]> = {
  full: [320, 390, 768, 1024, 1440, 1920, 2560],
  lite: [390, 1440, 1920],
};
export const MAX_LINES = 30;
const ITEM_LIMIT = 3;
const trunc = (s: string, n = 150) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
const norm = (p: string) => p.replace(/\\/g, "/");

// ---------- command steps ----------
export type Exec = (cmd: string) => { code: number; output: string };
export const shellExec: Exec = (cmd) => {
  const r = spawnSync(cmd, {
    shell: true,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  return { code: r.status ?? 1, output: (r.stdout ?? "") + (r.stderr ?? "") };
};

/** Pick the most useful failing lines from tool output. */
export function failureItems(output: string): string[] {
  const lines = output
    .split(/\r?\n/)
    .map((l) => l.replace(/\x1b\[[0-9;]*m/g, "").trimEnd())
    .filter((l) => l.trim());
  const hits = lines.filter((l) =>
    /error|fail|✗|×|✖|FAIL|not ok|invalid|cannot|expected/i.test(l),
  );
  return (hits.length ? hits : lines.slice(-ITEM_LIMIT)).map((l) => trunc(l.trim()));
}

export function commandStep(name: string, cmd: string, exec: Exec): Step {
  return {
    name,
    run() {
      const { code, output } = exec(cmd);
      return code === 0
        ? { status: "pass", items: [] }
        : { status: "fail", items: failureItems(output), note: `exit ${code}: ${cmd}` };
    },
  };
}

// ---------- in-process checks (read-only) ----------
export function conformStep(root: string, id: string): Step {
  return {
    name: "conform",
    run() {
      const { dir } = findTemplate(root, id);
      const r = checkTemplate(dir);
      return {
        status: r.findings.length ? "fail" : "pass",
        items: r.findings.map((f) => `${f.code}: ${f.message}`),
      };
    },
  };
}

export function contrastStep(o: Opts): Step {
  return {
    name: "contrast",
    run() {
      const { dir } = findTemplate(o.root, o.id);
      // dry-run: measures only; the report file goes to the git-ignored out dir
      const r = tokensRun({ ...o, dryRun: true, out: join(o.out, "_tokens") }, dir);
      const c = (r.report as { contrast: { checked: number; failures: Contrast[] } })
        .contrast;
      if (!c.checked)
        return { status: "skip", items: [], note: "no foreground/background rules found" };
      return {
        status: c.failures.length ? "fail" : "pass",
        items: c.failures.map(
          (f) => `${f.selector} ${f.fg} on ${f.bg} = ${f.ratio}:1 (${f.file})`,
        ),
        note: `${c.checked} pairs checked (flat rules only)`,
      };
    },
  };
}
type Contrast = { selector: string; fg: string; bg: string; ratio: number; file: string };

// ---------- browser checks ----------
export type PageFacts = {
  scrollWidth: number;
  clientWidth: number;
  widest: string;
  running: string[];
};
/** Runs in the page. Kept self-contained: it is serialised by Playwright. */
export function inPage(): PageFacts {
  const de = document.documentElement;
  let widest = "";
  let max = de.clientWidth;
  for (const el of Array.from(document.body.querySelectorAll("*"))) {
    const r = el.getBoundingClientRect();
    if (r.width && r.right > max + 1) {
      max = r.right;
      widest = el.tagName.toLowerCase() + (el.className && typeof el.className === "string" ? "." + el.className.split(" ")[0] : "");
    }
  }
  const running = document
    .getAnimations()
    .filter((a) => {
      const t = a.effect?.getComputedTiming();
      return a.playState === "running" && t && t.iterations === Infinity;
    })
    .map((a) => (a as CSSAnimation).animationName ?? a.id ?? "animation");
  return { scrollWidth: de.scrollWidth, clientWidth: de.clientWidth, widest, running };
}

export function judge(
  facts: PageFacts,
  motion: "normal" | "reduced",
): string | null {
  if (facts.scrollWidth > facts.clientWidth + 1)
    return `horizontal overflow ${facts.scrollWidth}>${facts.clientWidth}${facts.widest ? " at " + facts.widest : ""}`;
  if (motion === "reduced" && facts.running.length)
    return `${facts.running.length} infinite animation(s) still running under reduced motion: ${facts.running.slice(0, 3).join(", ")}`;
  return null;
}

export type Browser = {
  check(
    url: string,
    width: number,
    motion: "normal" | "reduced",
    shot?: string,
  ): Promise<PageFacts>;
  close(): Promise<void>;
};
export async function launchBrowser(): Promise<Browser> {
  const { chromium } = await import("playwright");
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  return {
    async check(url, width, motion, shot) {
      const ctx = await b.newContext({
        viewport: { width, height: 900 },
        reducedMotion: motion === "reduced" ? "reduce" : "no-preference",
      });
      try {
        const page = await ctx.newPage();
        await page.goto(url, { waitUntil: "load" });
        await page.waitForTimeout(300);
        const facts = await page.evaluate(inPage);
        if (shot) await page.screenshot({ path: shot });
        return facts;
      } finally {
        await ctx.close();
      }
    },
    close: () => b.close(),
  };
}

export function browserStep(a: {
  base?: string;
  paths: string[];
  widths: number[];
  outDir: string;
  shots: boolean;
  open: () => Promise<Browser>;
}): Step {
  return {
    name: "overflow+motion",
    async run() {
      if (!a.base)
        return { status: "skip", items: [], note: "no --url; start the site and pass --url to verify" };
      let b: Browser;
      try {
        b = await a.open();
      } catch (e) {
        return { status: "skip", items: [], note: "browser unavailable: " + trunc((e as Error).message, 100) };
      }
      const items: string[] = [];
      let n = 0;
      try {
        for (const p of a.paths)
          for (const w of a.widths)
            for (const m of ["normal", "reduced"] as const) {
              n++;
              const slug = (p.replace(/\W+/g, "-").replace(/^-|-$/g, "") || "home") + `-${w}-${m}`;
              const shot = a.shots ? join(a.outDir, "shots", slug + ".png") : undefined;
              if (shot) mkdirSync(join(a.outDir, "shots"), { recursive: true });
              try {
                const msg = judge(await b.check(a.base.replace(/\/$/, "") + p, w, m, shot), m);
                if (msg) items.push(`${p || "/"} @${w} ${m}: ${msg}`);
              } catch (e) {
                items.push(`${p || "/"} @${w} ${m}: ${trunc((e as Error).message, 100)}`);
              }
            }
      } finally {
        await b.close();
      }
      return {
        status: items.length ? "fail" : "pass",
        items,
        note: `${n} page/width/motion combinations at ${a.widths.join(",")}px`,
      };
    },
  };
}

export type Scores = Record<string, number>;
export function lighthouseStep(a: {
  base?: string;
  min?: number;
  measure: (url: string) => Promise<Scores>;
}): Step {
  return {
    name: "lighthouse",
    async run() {
      if (!a.base) return { status: "skip", items: [], note: "no --url" };
      try {
        const s = await a.measure(a.base);
        const low = Object.entries(s).filter(([, v]) => a.min !== undefined && v < a.min);
        return {
          status: low.length ? "fail" : "pass",
          items: low.map(([k, v]) => `${k} ${v} < ${a.min}`),
          note: Object.entries(s).map(([k, v]) => `${k} ${v}`).join(", "),
        };
      } catch (e) {
        return { status: "skip", items: [], note: trunc((e as Error).message, 100) };
      }
    },
  };
}

// ---------- runner and formatting ----------
export type Report = {
  id: string;
  mode: Mode;
  widths: number[];
  result: Status;
  steps: { name: string; status: Status; note?: string; items: string[] }[];
  shots?: string;
};

export async function runSteps(
  id: string,
  mode: Mode,
  steps: Step[],
  failFast = false,
): Promise<Report> {
  const out: Report["steps"] = [];
  for (const s of steps) {
    let r: StepResult;
    try {
      r = await s.run();
    } catch (e) {
      r = { status: "fail", items: [trunc((e as Error).message)] };
    }
    out.push({ name: s.name, ...r });
    if (failFast && r.status === "fail") break;
  }
  return {
    id,
    mode,
    widths: WIDTHS[mode],
    result: out.some((s) => s.status === "fail") ? "fail" : "pass",
    steps: out,
  };
}

/** At most MAX_LINES lines. Passing steps take one line each. */
export function format(r: Report, reportPath: string): string {
  const skipped = r.steps.filter((s) => s.status === "skip");
  const head = `gate ${r.id} (${r.mode}) ${r.result.toUpperCase()}`;
  const body: string[] = [];
  for (const s of r.steps) {
    const tag = s.status.toUpperCase().padEnd(4);
    if (s.status === "fail") {
      body.push(`${tag} ${s.name} (${s.items.length || "?"})`);
      for (const it of s.items.slice(0, ITEM_LIMIT)) body.push(`  - ${it}`);
      if (s.items.length > ITEM_LIMIT) body.push(`  ...${s.items.length - ITEM_LIMIT} more in report`);
    } else if (s.status === "skip") body.push(`${tag} ${s.name}: ${s.note ?? "not run"}`);
    else body.push(`${tag} ${s.name}`);
  }
  const tail = [
    ...(skipped.length ? [`not verified: ${skipped.map((s) => s.name).join(", ")}`] : []),
    ...(r.shots ? [`screenshots: ${r.shots}`] : []),
    `report: ${reportPath}`,
  ];
  const lines = [head, ...body, ...tail];
  if (lines.length > MAX_LINES) {
    const keep = MAX_LINES - tail.length - 1;
    lines.splice(keep, lines.length - keep - tail.length, "  ...truncated, see report");
  }
  return lines.join("\n");
}

export function writeReport(r: Report, out: string): string {
  const p = join(out, r.id, "gate-report.json");
  mkdirSync(join(out, r.id), { recursive: true });
  writeFileSync(p, JSON.stringify(r, null, 2) + "\n");
  return norm(p);
}

export async function run(argv: string[], exec: Exec = shellExec) {
  const { values } = parseArgs({
    args: argv,
    options: {
      id: { type: "string" },
      lite: { type: "boolean", default: false },
      root: { type: "string", default: "templates" },
      public: { type: "string", default: "public/templates" },
      out: { type: "string", default: ".vault-reports" },
      url: { type: "string" },
      screenshots: { type: "boolean", default: false },
      lighthouse: { type: "boolean", default: false },
      "min-score": { type: "string" },
      "fail-fast": { type: "boolean", default: false },
    },
  });
  if (!values.id)
    return {
      out: "Usage: npm run gate -- --id X [--lite] [--url http://localhost:3000] [--screenshots] [--lighthouse [--min-score 0.9]]",
      code: 2,
    };
  const mode: Mode = values.lite ? "lite" : "full";
  const o: Opts = {
    id: values.id,
    root: values.root!,
    pub: values.public!,
    out: values.out!,
    dryRun: true,
    maxImageKb: 500,
    maxVideoMb: 8,
  };
  let paths: string[];
  let dir: string;
  try {
    const t = findTemplate(o.root, o.id);
    dir = norm(t.dir);
    paths = (t.manifest.pages ?? []).map((p) => (p.path === "/" ? "" : p.path));
    if (!paths.length) paths = [""];
  } catch (e) {
    return { out: (e as Error).message, code: 2 };
  }
  const outDir = join(o.out, o.id);
  const base = values.url ? values.url.replace(/\/$/, "") + "/preview/" + o.id : undefined;
  const steps: Step[] = [
    commandStep("validate", "npm run --silent validate", exec),
    conformStep(o.root, o.id),
    contrastStep(o),
    commandStep("lint", `npx eslint ${JSON.stringify(dir)}`, exec),
    commandStep("types", "npm run --silent typecheck", exec),
    commandStep("tests", "npm test --silent", exec),
    browserStep({
      base,
      paths,
      widths: WIDTHS[mode],
      outDir,
      shots: values.screenshots!,
      open: launchBrowser,
    }),
  ];
  if (values.lighthouse)
    steps.push(
      lighthouseStep({
        base,
        min: values["min-score"] ? Number(values["min-score"]) : undefined,
        measure: measureLighthouse,
      }),
    );
  else steps.push({ name: "lighthouse", run: () => ({ status: "skip", items: [], note: "optional; pass --lighthouse --url" }) });

  const report = await runSteps(o.id, mode, steps, values["fail-fast"]);
  if (values.screenshots && base) report.shots = norm(join(outDir, "shots"));
  const p = writeReport(report, o.out);
  return { out: format(report, p), code: report.result === "fail" ? 1 : 0 };
}

async function measureLighthouse(url: string): Promise<Scores> {
  const { chromium } = await import("playwright");
  const { mkdtempSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { measure } = await import("../lib/studio/local-audit");
  const dir = mkdtempSync(join(tmpdir(), "gate-lh-"));
  const ctx = await chromium.launchPersistentContext(dir, {
    executablePath: process.env.CHROMIUM_PATH,
    args: ["--remote-debugging-port=0"],
  });
  try {
    const port = Number(
      readFileSync(join(dir, "DevToolsActivePort"), "utf8").split("\n")[0],
    );
    const r = await measure(url, port, "mobile");
    return r.metrics as unknown as Scores;
  } finally {
    await ctx.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run(process.argv.slice(2)).then((r) => {
    console.log(r.out);
    process.exitCode = r.code;
  });
}
