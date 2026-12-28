import { DatabaseSync } from "node:sqlite";
import { chmodSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, copyFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { randomBytes } from "node:crypto";
import { closeDb, db } from "../store";
import { latest, migrate, pendingMigrations, schemaVersion } from "../migrate";
import { logSend } from "../messaging/log";

/**
 * Backups are SQLite snapshots (VACUUM INTO: consistent while the app is running) written only to the local
 * directory STUDIO_DIR/backups, mode 0700 for the folder and 0600 for files. They contain personal data and the
 * unsubscribe and pitch tokens, so they are never uploaded, never logged and the folder must stay out of git.
 * Restore never runs by itself: it is the command `npm run studio:restore -- <file> --confirm`.
 */
export const studioDir = () => resolve(process.env.STUDIO_DIR || ".studio");
export const backupDir = () => join(studioDir(), "backups");
export const livePath = () => join(studioDir(), "studio.sqlite");

export type BackupKind = "manual" | "pre-restore";
export type BackupInfo = { name: string; kind: BackupKind; bytes: number; createdAt: string };

const NAME = /^studio-(manual|pre-restore)-\d{8}T\d{6}Z-[0-9a-f]{6}\.sqlite$/;
export const validName = (n: string) => NAME.test(n);
const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");

function ensureDir() {
  const dir = backupDir();
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  try {
    chmodSync(dir, 0o700);
  } catch {
    /* not supported on this file system (Windows) */
  }
  return dir;
}
const lock = (file: string) => {
  try {
    chmodSync(file, 0o600);
  } catch {
    /* not supported on this file system (Windows) */
  }
};

/** Writes a snapshot of an open database into the backups folder. */
export function snapshot(source: DatabaseSync, kind: BackupKind, now = new Date()): BackupInfo {
  const dir = ensureDir();
  const name = `studio-${kind}-${stamp(now)}-${randomBytes(3).toString("hex")}.sqlite`;
  const file = join(dir, name);
  if (existsSync(file)) throw Error("Backup already exists");
  source.exec(`VACUUM INTO '${file.replaceAll("'", "''")}'`);
  lock(file);
  return { name, kind, bytes: statSync(file).size, createdAt: now.toISOString() };
}

/** Backup now (owner action). The file name is returned, never the contents. */
export function createBackup(now = new Date()) {
  const info = snapshot(db(), "manual", now);
  logSend("backup", `manual backup ${info.name} (${info.bytes} bytes)`, {}, now);
  return info;
}

export function listBackups(): BackupInfo[] {
  const dir = backupDir();
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter(validName)
    .map((name) => {
      const s = statSync(join(dir, name));
      return { name, kind: name.startsWith("studio-pre-restore") ? ("pre-restore" as const) : ("manual" as const), bytes: s.size, createdAt: s.mtime.toISOString() };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.name.localeCompare(a.name));
}

/** Absolute path of a listed backup. Only names produced by this module are accepted (no path traversal). */
export function backupPath(name: string) {
  if (!validName(name)) throw Error("Backup not found");
  const file = join(backupDir(), basename(name));
  if (!existsSync(file)) throw Error("Backup not found");
  return file;
}

export type Verification = { ok: true; schemaVersion: number; needsUpgrade: boolean; counts: Record<string, number> } | { ok: false; error: string };
const REQUIRED = ["leads", "studio_settings", "messages", "suppression", "send_log"];
const COUNTED = ["leads", "messages", "templates", "sequences", "suppression", "send_log", "tasks"];

/** Read-only checks of any SQLite file: integrity, required tables, schema not newer than this app. Never modifies it. */
export function verifyFile(file: string): Verification {
  if (!existsSync(file)) return { ok: false, error: "File not found" };
  let d: DatabaseSync | undefined;
  try {
    d = new DatabaseSync(file, { readOnly: true });
    const integrity = d.prepare("PRAGMA integrity_check").all() as { integrity_check: string }[];
    if (integrity.length !== 1 || integrity[0].integrity_check !== "ok") return { ok: false, error: "Integrity check failed: the file is damaged" };
    const tables = new Set((d.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map((r) => r.name));
    const missing = REQUIRED.filter((t) => !tables.has(t));
    if (missing.length) return { ok: false, error: `Not a Studio database (missing ${missing.join(", ")})` };
    const version = schemaVersion(d);
    if (version > latest) return { ok: false, error: `Backup is from a newer Studio (schema ${version}, this app supports ${latest})` };
    const counts: Record<string, number> = {};
    for (const t of COUNTED) if (tables.has(t)) counts[t] = (d.prepare(`SELECT count(*) n FROM ${t}`).get() as { n: number }).n;
    return { ok: true, schemaVersion: version, needsUpgrade: pendingMigrations(d).length > 0, counts };
  } catch {
    return { ok: false, error: "Not a readable SQLite database" };
  } finally {
    d?.close();
  }
}

export function verifyBackup(name: string) {
  return verifyFile(backupPath(name));
}

/** True while a worker holds its lease: restore refuses so nothing writes during the swap. */
export function workerActive(d: DatabaseSync, now = new Date()) {
  try {
    const row = d.prepare("SELECT expires_at FROM worker_lock WHERE name IS NOT NULL ORDER BY expires_at DESC LIMIT 1").get() as { expires_at: string } | undefined;
    return !!row && row.expires_at > now.toISOString();
  } catch {
    return false;
  }
}

export type RestoreResult = { restoredFrom: string; preRestore: BackupInfo; schemaVersion: number; counts: Record<string, number> };

/**
 * Replaces the live database with a backup. Order matters: (1) validate the source read-only, (2) copy it to a
 * temporary file next to the live database and upgrade/validate that copy, (3) snapshot the live database as a
 * pre-restore backup, (4) swap. Any failure before step 4 leaves the live database untouched. The caller must
 * stop the app and the worker first; a live worker lease aborts the restore.
 */
export function restoreFrom(source: string, opts: { now?: Date; ignoreWorker?: boolean } = {}): RestoreResult {
  const now = opts.now ?? new Date();
  const src = resolve(source);
  const v = verifyFile(src);
  if (!v.ok) throw Error(v.error);
  const live = livePath();
  if (resolve(src) === resolve(live)) throw Error("The source is the live database");
  const tmp = join(studioDir(), `restore-${randomBytes(4).toString("hex")}.tmp.sqlite`);
  let preRestore: BackupInfo | undefined;
  try {
    copyFileSync(src, tmp);
    lock(tmp);
    const t = new DatabaseSync(tmp);
    try {
      t.exec("PRAGMA journal_mode=DELETE");
      migrate(t, undefined, false); // bring an older backup to the current schema, on the copy only
      const again = t.prepare("PRAGMA integrity_check").all() as { integrity_check: string }[];
      if (again[0]?.integrity_check !== "ok") throw Error("Upgraded copy failed the integrity check");
    } finally {
      t.close();
    }
    const checked = verifyFile(tmp);
    if (!checked.ok) throw Error(checked.error);
    if (existsSync(live)) {
      const current = db();
      if (!opts.ignoreWorker && workerActive(current, now)) throw Error("A worker is running. Stop `npm run studio:worker` first.");
      preRestore = snapshot(current, "pre-restore", now);
      const pre = verifyFile(join(backupDir(), preRestore.name));
      if (!pre.ok) throw Error("The pre-restore backup could not be verified; nothing was changed");
    }
    closeDb();
    for (const ext of ["-wal", "-shm"]) rmSync(live + ext, { force: true });
    renameSync(tmp, live);
    return { restoredFrom: basename(src), preRestore: preRestore ?? { name: "", kind: "pre-restore", bytes: 0, createdAt: now.toISOString() }, schemaVersion: checked.schemaVersion, counts: checked.counts };
  } finally {
    rmSync(tmp, { force: true });
  }
}
