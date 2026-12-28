import { createHash, createHmac, randomBytes } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { db } from "../store";
import { migrate } from "../migrate";
import { backupDir, backupPath, createBackup, studioDir, verifyFile } from "../backup/backup";
import { redact } from "../security/redact";
import { audit, system, type Actor } from "../team/audit";

/**
 * Scheduled off-site backup. Targets sit behind `ObjectStore` so tests use in-memory and local-folder fakes and
 * nothing real is ever contacted from dev or tests. S3 credentials come only from the environment
 * (STUDIO_BACKUP_S3_KEY_ID / STUDIO_BACKUP_S3_SECRET), never from the database or the UI.
 * Backups hold personal data and tokens: use a private bucket with server-side encryption (see DEPLOY.md).
 */
export interface ObjectStore {
  readonly kind: string;
  put(name: string, data: Buffer): Promise<void>;
  get(name: string): Promise<Buffer>;
}

export type OffsiteConfig = {
  kind: "off" | "local" | "s3";
  intervalHours: number;
  path: string; // local: absolute folder
  endpoint: string; // s3: https://s3.eu-west-1.amazonaws.com or any S3-compatible endpoint
  bucket: string;
  region: string;
  prefix: string;
};
export const defaultOffsite: OffsiteConfig = { kind: "off", intervalHours: 24, path: "", endpoint: "", bucket: "", region: "us-east-1", prefix: "studio/" };
const KEY = "offsite_backup";
export function getOffsite(): OffsiteConfig {
  const r = db().prepare("SELECT value FROM studio_settings WHERE name=?").get(KEY) as { value: string } | undefined;
  try {
    return { ...defaultOffsite, ...(r ? JSON.parse(r.value) : {}) };
  } catch {
    return defaultOffsite;
  }
}
const str = (v: unknown, max: number) => String(v ?? "").replace(/[\u0000-\u001f]/g, "").trim().slice(0, max);
export function saveOffsite(actor: Actor, raw: Partial<OffsiteConfig>, now = new Date()): OffsiteConfig {
  const kind = raw.kind === "local" || raw.kind === "s3" ? raw.kind : "off";
  const c: OffsiteConfig = {
    kind,
    intervalHours: Math.min(168, Math.max(1, Math.floor(Number(raw.intervalHours) || 24))),
    path: str(raw.path, 400),
    endpoint: str(raw.endpoint, 200).replace(/\/+$/, ""),
    bucket: str(raw.bucket, 80),
    region: str(raw.region, 40) || "us-east-1",
    prefix: str(raw.prefix, 80).replace(/^\/+/, ""),
  };
  if (kind === "local") {
    if (!isAbsolute(c.path) || c.path.split(/[\\/]/).includes("..")) throw Error("Use an absolute folder path without ..");
    if (resolve(c.path) === resolve(backupDir())) throw Error("Pick a folder outside Studio's own backups (that is not off-site)");
  }
  if (kind === "s3") {
    if (!/^https:\/\/[^\s/]+$/.test(c.endpoint)) throw Error("Endpoint must be an https:// address");
    if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(c.bucket)) throw Error("Enter a valid bucket name");
  }
  db().prepare("INSERT INTO studio_settings(name,value) VALUES(?,?) ON CONFLICT(name) DO UPDATE SET value=excluded.value").run(KEY, JSON.stringify(c));
  audit(actor, "offsite.config", kind, kind === "s3" ? `${c.endpoint}/${c.bucket}` : c.path, "", now);
  return c;
}
export const s3Credentials = () => {
  const id = process.env.STUDIO_BACKUP_S3_KEY_ID;
  const secret = process.env.STUDIO_BACKUP_S3_SECRET;
  return id && secret ? { id, secret } : undefined;
};

// ---- stores ---------------------------------------------------------------------------------------
export class LocalDirStore implements ObjectStore {
  readonly kind = "local";
  constructor(private dir: string) {}
  async put(name: string, data: Buffer) {
    if (!/^[\w.-]+$/.test(name)) throw Error("Bad file name");
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    writeFileSync(join(this.dir, name), data, { mode: 0o600 });
  }
  async get(name: string) {
    if (!/^[\w.-]+$/.test(name)) throw Error("Bad file name");
    return readFileSync(join(this.dir, name));
  }
}
const hex = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");
const hmac = (k: Buffer | string, d: string) => createHmac("sha256", k).update(d).digest();
/** Minimal AWS Signature V4 for PUT/GET object (path-style addressing, works with S3-compatible services). */
export class S3Store implements ObjectStore {
  readonly kind = "s3";
  constructor(
    private c: { endpoint: string; bucket: string; region: string; prefix: string },
    private creds: { id: string; secret: string },
    private fetcher: typeof fetch = fetch,
    private clock: () => Date = () => new Date(),
  ) {}
  private async call(method: "PUT" | "GET", name: string, body?: Buffer) {
    const u = new URL(`${this.c.endpoint}/${this.c.bucket}/${(this.c.prefix + name).split("/").map(encodeURIComponent).join("/")}`);
    const now = this.clock();
    const amz = now.toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
    const day = amz.slice(0, 8);
    const payload = hex(body ?? Buffer.alloc(0));
    const headers: Record<string, string> = { host: u.host, "x-amz-content-sha256": payload, "x-amz-date": amz };
    const signed = Object.keys(headers).sort();
    const canonical = [method, u.pathname, "", signed.map((h) => `${h}:${headers[h]}\n`).join(""), signed.join(";"), payload].join("\n");
    const scope = `${day}/${this.c.region}/s3/aws4_request`;
    const toSign = ["AWS4-HMAC-SHA256", amz, scope, hex(canonical)].join("\n");
    const key = hmac(hmac(hmac(hmac("AWS4" + this.creds.secret, day), this.c.region), "s3"), "aws4_request");
    const authorization = `AWS4-HMAC-SHA256 Credential=${this.creds.id}/${scope}, SignedHeaders=${signed.join(";")}, Signature=${createHmac("sha256", key).update(toSign).digest("hex")}`;
    const send = { "x-amz-content-sha256": payload, "x-amz-date": amz }; // fetch sets Host itself
    const res = await this.fetcher(u, { method, headers: { ...send, Authorization: authorization }, body: body ? new Uint8Array(body) : undefined, redirect: "error", signal: AbortSignal.timeout(120_000) });
    if (!res.ok) throw Error(`Storage answered HTTP ${res.status}`);
    return res;
  }
  async put(name: string, data: Buffer) {
    await this.call("PUT", name, data);
  }
  async get(name: string) {
    return Buffer.from(await (await this.call("GET", name)).arrayBuffer());
  }
}
export function storeFor(c: OffsiteConfig, fetcher?: typeof fetch): ObjectStore {
  if (c.kind === "local") return new LocalDirStore(c.path);
  if (c.kind === "s3") {
    const creds = s3Credentials();
    if (!creds) throw Error("Set STUDIO_BACKUP_S3_KEY_ID and STUDIO_BACKUP_S3_SECRET in the server environment");
    return new S3Store(c, creds, fetcher);
  }
  throw Error("Off-site backup is switched off");
}

// ---- restore drill --------------------------------------------------------------------------------
/**
 * Proves a downloaded copy can really be restored: it is copied to a scratch file, upgraded to the current schema
 * exactly like `studio:restore` does, passes SQLite's integrity check and has the expected number of leads.
 */
export function restoreDrill(file: string, expectLeads: number): { ok: boolean; detail: string } {
  const v = verifyFile(file);
  if (!v.ok) return { ok: false, detail: v.error };
  const tmp = join(studioDir(), `drill-${randomBytes(4).toString("hex")}.tmp.sqlite`);
  let d: DatabaseSync | undefined;
  try {
    copyFileSync(file, tmp);
    d = new DatabaseSync(tmp);
    d.exec("PRAGMA journal_mode=DELETE");
    migrate(d, undefined, false);
    const ok = (d.prepare("PRAGMA integrity_check").all() as { integrity_check: string }[])[0]?.integrity_check === "ok";
    const n = (d.prepare("SELECT count(*) n FROM leads").get() as { n: number }).n;
    if (!ok) return { ok: false, detail: "Integrity check failed after upgrade" };
    if (n !== expectLeads) return { ok: false, detail: `Lead count differs (${n} restored, ${expectLeads} expected)` };
    return { ok: true, detail: `${n} leads, schema ${v.schemaVersion}` };
  } catch (e) {
    return { ok: false, detail: redact(e).slice(0, 160) };
  } finally {
    d?.close();
    rmSync(tmp, { force: true });
  }
}

// ---- run and schedule -----------------------------------------------------------------------------
export type RunRow = { id: number; ts: string; target: string; name: string; bytes: number; sha256: string; status: string; verified: boolean; detail: string };
export function listRuns(limit = 20): RunRow[] {
  return (db().prepare("SELECT id,ts,target,name,bytes,sha256,status,verified,detail FROM backup_runs ORDER BY id DESC LIMIT ?").all(limit) as (Omit<RunRow, "verified"> & { verified: number })[]).map((r) => ({ ...r, verified: !!r.verified }));
}
const record = (now: Date, target: string, row: Partial<Omit<RunRow, "id" | "ts" | "target" | "verified">> & { verified?: boolean }) =>
  db()
    .prepare("INSERT INTO backup_runs(ts,target,name,bytes,sha256,status,verified,detail) VALUES(?,?,?,?,?,?,?,?)")
    .run(now.toISOString(), target, row.name ?? "", row.bytes ?? 0, row.sha256 ?? "", row.status ?? "failed", row.verified ? 1 : 0, (row.detail ?? "").slice(0, 300));

/** Snapshot, upload, download again, compare hashes and run the restore drill. Records the outcome either way. */
export async function runOffsite(opts: { store?: ObjectStore; now?: Date; actor?: Actor } = {}) {
  const now = opts.now ?? new Date();
  const actor = opts.actor ?? system;
  const cfg = getOffsite();
  let target: string = cfg.kind;
  try {
    const store = opts.store ?? storeFor(cfg);
    target = store.kind;
    const info = createBackup(now);
    const file = backupPath(info.name);
    const data = readFileSync(file);
    const sum = hex(data);
    const leads = (db().prepare("SELECT count(*) n FROM leads").get() as { n: number }).n;
    await store.put(info.name, data);
    const back = await store.get(info.name);
    if (hex(back) !== sum) throw Error("Stored copy does not match the original (hash differs)");
    const copy = join(studioDir(), `offsite-check-${randomBytes(4).toString("hex")}.tmp.sqlite`);
    let drill: { ok: boolean; detail: string };
    try {
      writeFileSync(copy, back, { mode: 0o600 });
      drill = restoreDrill(copy, leads);
    } finally {
      rmSync(copy, { force: true });
    }
    record(now, target, { name: info.name, bytes: statSync(file).size, sha256: sum, status: drill.ok ? "ok" : "restore-test-failed", verified: drill.ok, detail: drill.detail });
    audit(actor, "offsite.run", info.name, drill.ok ? "uploaded and restore test passed" : drill.detail, "", now);
    return { ok: drill.ok, name: info.name, detail: drill.detail };
  } catch (e) {
    const detail = redact(e).slice(0, 200);
    record(now, target, { status: "failed", detail });
    audit(actor, "offsite.run", "", "failed: " + detail, "", now);
    return { ok: false, name: "", detail };
  }
}
/** Due when switched on and the last successful run is older than the interval (a failure waits one hour before the next try). */
export function offsiteDue(now = new Date()) {
  const c = getOffsite();
  if (c.kind === "off") return false;
  const last = db().prepare("SELECT ts,status FROM backup_runs ORDER BY id DESC LIMIT 1").get() as { ts: string; status: string } | undefined;
  if (!last) return true;
  const gap = last.status === "ok" ? c.intervalHours * 3_600_000 : 3_600_000;
  return now.getTime() - Date.parse(last.ts) >= gap;
}
