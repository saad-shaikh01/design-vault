import type { DatabaseSync } from "node:sqlite";
import { existsSync } from "node:fs";
import { rebuildIndex } from "./index-sync";
import { deliverySchema } from "./portal/schema";
import { defaultTemplates, lastNote } from "./messaging/defaults";

type Migration = {
  version: number;
  name: string;
  up: (d: DatabaseSync) => void;
};

/** Idempotent migrations. Never drop columns or rewrite leads.body. */
export const migrations: Migration[] = [
  {
    version: 1,
    name: "studio v3 foundations",
    up(d) {
      d.exec(`
 CREATE TABLE IF NOT EXISTS leads_index(
  id TEXT PRIMARY KEY,name TEXT NOT NULL DEFAULT '',industry TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',stage TEXT NOT NULL DEFAULT '',state TEXT NOT NULL DEFAULT '',
  score INTEGER NOT NULL DEFAULT 0,source TEXT NOT NULL DEFAULT '',email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',has_email INTEGER NOT NULL DEFAULT 0,has_phone INTEGER NOT NULL DEFAULT 0,
  tags TEXT NOT NULL DEFAULT '',owner_note TEXT NOT NULL DEFAULT '',last_activity TEXT NOT NULL DEFAULT '',
  next_action_at TEXT NOT NULL DEFAULT '',suppressed INTEGER NOT NULL DEFAULT 0,
  created TEXT NOT NULL DEFAULT '',has_demo INTEGER NOT NULL DEFAULT 0,share_expires INTEGER NOT NULL DEFAULT 0,
  sent INTEGER NOT NULL DEFAULT 0,updated_at TEXT NOT NULL DEFAULT '',search TEXT NOT NULL DEFAULT '');
 CREATE INDEX IF NOT EXISTS leads_index_stage ON leads_index(stage);
 CREATE INDEX IF NOT EXISTS leads_index_industry ON leads_index(industry);
 CREATE INDEX IF NOT EXISTS leads_index_city ON leads_index(city);
 CREATE INDEX IF NOT EXISTS leads_index_score ON leads_index(score);
 CREATE INDEX IF NOT EXISTS leads_index_next ON leads_index(next_action_at);
 CREATE INDEX IF NOT EXISTS leads_index_updated ON leads_index(updated_at);
 CREATE VIRTUAL TABLE IF NOT EXISTS leads_fts USING fts5(id UNINDEXED,name,industry,city,services,notes);
 CREATE TABLE IF NOT EXISTS messages(
  id TEXT PRIMARY KEY,lead_id TEXT NOT NULL,channel TEXT NOT NULL,kind TEXT NOT NULL DEFAULT 'first',
  subject TEXT NOT NULL DEFAULT '',body TEXT NOT NULL DEFAULT '',status TEXT NOT NULL DEFAULT 'draft',
  scheduled_at TEXT,sent_at TEXT,provider TEXT,provider_id TEXT,error TEXT,sequence_id TEXT,step INTEGER,
  template_id TEXT,created_at TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS messages_lead ON messages(lead_id);
 CREATE INDEX IF NOT EXISTS messages_status ON messages(status,scheduled_at);
 CREATE TABLE IF NOT EXISTS templates(
  id TEXT PRIMARY KEY,name TEXT NOT NULL,channel TEXT NOT NULL,subject TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',kind TEXT NOT NULL DEFAULT 'first',active INTEGER NOT NULL DEFAULT 1,updated_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS sequences(id TEXT PRIMARY KEY,name TEXT NOT NULL,active INTEGER NOT NULL DEFAULT 1);
 CREATE TABLE IF NOT EXISTS sequence_steps(
  id TEXT PRIMARY KEY,sequence_id TEXT NOT NULL,position INTEGER NOT NULL,channel TEXT NOT NULL,
  delay_days INTEGER NOT NULL DEFAULT 0,template_id TEXT,condition TEXT NOT NULL DEFAULT 'no_reply');
 CREATE TABLE IF NOT EXISTS lead_sequences(
  lead_id TEXT NOT NULL,sequence_id TEXT NOT NULL,step INTEGER NOT NULL DEFAULT 0,
  started_at TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'active',PRIMARY KEY(lead_id,sequence_id));
 CREATE TABLE IF NOT EXISTS suppression(
  key TEXT PRIMARY KEY,kind TEXT NOT NULL,reason TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS send_log(
  id INTEGER PRIMARY KEY AUTOINCREMENT,ts TEXT NOT NULL,lead_id TEXT,message_id TEXT,
  channel TEXT,action TEXT NOT NULL,detail TEXT NOT NULL DEFAULT '');
 CREATE TRIGGER IF NOT EXISTS send_log_no_update BEFORE UPDATE ON send_log
  BEGIN SELECT RAISE(ABORT,'send_log is append-only'); END;
 CREATE TRIGGER IF NOT EXISTS send_log_no_delete BEFORE DELETE ON send_log
  BEGIN SELECT RAISE(ABORT,'send_log is append-only'); END;
 CREATE TABLE IF NOT EXISTS activity(
  id INTEGER PRIMARY KEY AUTOINCREMENT,lead_id TEXT NOT NULL,ts TEXT NOT NULL,type TEXT NOT NULL,detail TEXT NOT NULL DEFAULT '');
 CREATE INDEX IF NOT EXISTS activity_lead ON activity(lead_id,ts);
 CREATE TABLE IF NOT EXISTS tasks(
  id TEXT PRIMARY KEY,lead_id TEXT NOT NULL,due_at TEXT,title TEXT NOT NULL,done INTEGER NOT NULL DEFAULT 0);
 CREATE TABLE IF NOT EXISTS saved_views(id TEXT PRIMARY KEY,name TEXT NOT NULL,query TEXT NOT NULL DEFAULT '{}');`);
      rebuildIndex(d);
    },
  },
  {
    version: 2,
    name: "leads list indexes",
    up(d) {
      d.exec(`
 CREATE INDEX IF NOT EXISTS leads_index_state ON leads_index(state);
 CREATE INDEX IF NOT EXISTS leads_index_source ON leads_index(source);
 CREATE INDEX IF NOT EXISTS leads_index_sort_created ON leads_index(created,id);
 CREATE INDEX IF NOT EXISTS leads_index_sort_score ON leads_index(score,id);
 CREATE INDEX IF NOT EXISTS leads_index_sort_name ON leads_index(name COLLATE NOCASE,id);
 CREATE INDEX IF NOT EXISTS leads_index_sort_activity ON leads_index(last_activity,id);`);
    },
  },
  {
    version: 3,
    name: "dashboard columns and lead tags",
    up(d) {
      // databases migrated by P0/P1 lack these columns; fresh ones already have them
      const have = (
        d.prepare("PRAGMA table_info(leads_index)").all() as { name: string }[]
      ).map((c) => c.name);
      for (const col of ["has_demo", "share_expires", "sent"])
        if (!have.includes(col))
          d.exec(
            `ALTER TABLE leads_index ADD COLUMN ${col} INTEGER NOT NULL DEFAULT 0`,
          );
      d.exec(`
 CREATE INDEX IF NOT EXISTS leads_index_share ON leads_index(share_expires);
 CREATE INDEX IF NOT EXISTS tasks_due ON tasks(done,due_at);`);
      rebuildIndex(d);
    },
  },
  {
    version: 4,
    name: "messaging core: unsubscribe tokens and default templates",
    up(d) {
      d.exec(`
 CREATE TABLE IF NOT EXISTS unsubscribe_tokens(
  token TEXT PRIMARY KEY,lead_id TEXT NOT NULL UNIQUE,created_at TEXT NOT NULL,used_at TEXT);
 CREATE INDEX IF NOT EXISTS messages_lead_status ON messages(lead_id,status);`);
      const ins = d.prepare(
        "INSERT OR IGNORE INTO templates(id,name,channel,subject,body,kind,active,updated_at) VALUES(?,?,?,?,?,?,1,?)",
      );
      const now = new Date().toISOString();
      for (const t of defaultTemplates)
        ins.run(t.id, t.name, t.channel, t.subject, t.body, t.kind, now);
    },
  },
  {
    version: 5,
    name: "email sending: recipient column and bounces",
    up(d) {
      const cols = d.prepare("PRAGMA table_info(messages)").all() as { name: string }[];
      if (!cols.some((c) => c.name === "recipient"))
        d.exec("ALTER TABLE messages ADD COLUMN recipient TEXT");
      d.exec(`
 CREATE TABLE IF NOT EXISTS bounces(
  id INTEGER PRIMARY KEY AUTOINCREMENT,ts TEXT NOT NULL,email TEXT NOT NULL,kind TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',lead_id TEXT,message_id TEXT);
 CREATE INDEX IF NOT EXISTS bounces_email ON bounces(email,ts);
 CREATE INDEX IF NOT EXISTS messages_sent_at ON messages(channel,status,sent_at);`);
    },
  },
  {
    version: 6,
    name: "whatsapp: index for inbound replies (consent and 24-hour window lookups)",
    up(d) {
      d.exec("CREATE INDEX IF NOT EXISTS messages_lead_channel_kind ON messages(lead_id,channel,kind,created_at)");
    },
  },
  {
    version: 7,
    name: "sequences: approval, worker lock, idempotent steps, default sequence",
    up(d) {
      const has = (t: string, c: string) =>
        (d.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).some((x) => x.name === c);
      const add = (t: string, c: string, def: string) => {
        if (!has(t, c)) d.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${def}`);
      };
      add("sequences", "skip_weekends", "INTEGER NOT NULL DEFAULT 0");
      add("sequences", "created_at", "TEXT NOT NULL DEFAULT ''");
      add("lead_sequences", "approved_at", "TEXT");
      add("lead_sequences", "stop_reason", "TEXT NOT NULL DEFAULT ''");
      add("lead_sequences", "updated_at", "TEXT NOT NULL DEFAULT ''");
      add("messages", "claimed_at", "TEXT");
      d.exec(`
 CREATE TABLE IF NOT EXISTS worker_lock(name TEXT PRIMARY KEY,holder TEXT NOT NULL,expires_at TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS lead_sequences_status ON lead_sequences(status,approved_at);
 CREATE INDEX IF NOT EXISTS sequence_steps_seq ON sequence_steps(sequence_id,position);
 CREATE UNIQUE INDEX IF NOT EXISTS messages_sequence_step ON messages(lead_id,sequence_id,step)
  WHERE sequence_id IS NOT NULL AND step IS NOT NULL;`);
      const now = new Date().toISOString();
      d.prepare(
        "INSERT OR IGNORE INTO templates(id,name,channel,subject,body,kind,active,updated_at) VALUES(?,?,?,?,?,?,1,?)",
      ).run(lastNote.id, lastNote.name, lastNote.channel, lastNote.subject, lastNote.body, lastNote.kind, now);
      d.prepare(
        "INSERT OR IGNORE INTO sequences(id,name,active,skip_weekends,created_at) VALUES('default-demo-outreach','Demo outreach',1,0,?)",
      ).run(now);
      const step = d.prepare(
        "INSERT OR IGNORE INTO sequence_steps(id,sequence_id,position,channel,delay_days,template_id,condition) VALUES(?,?,?,?,?,?, 'no_reply')",
      );
      (
        [
          ["email", 0, "default-email-first"],
          ["whatsapp", 2, "default-whatsapp-first"],
          ["email", 5, "default-email-followup"],
          ["email", 10, lastNote.id],
        ] as const
      ).forEach(([ch, day, tpl], i) =>
        step.run(`default-demo-outreach-${i}`, "default-demo-outreach", i, ch, day, tpl),
      );
    },
  },
  {
    version: 40,
    name: "billing: packages, proposals, invoices, payments, credit notes, recurring plans",
    up(d) {
      d.exec(`
 CREATE TABLE IF NOT EXISTS billing_packages(
  id TEXT PRIMARY KEY,kind TEXT NOT NULL,name TEXT NOT NULL,summary TEXT NOT NULL DEFAULT '',
  scope TEXT NOT NULL DEFAULT '',timeline TEXT NOT NULL DEFAULT '',price_minor INTEGER NOT NULL,
  currency TEXT NOT NULL,interval TEXT NOT NULL DEFAULT '',active INTEGER NOT NULL DEFAULT 1,
  position INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS proposals(
  id TEXT PRIMARY KEY,lead_id TEXT NOT NULL,token TEXT NOT NULL UNIQUE,status TEXT NOT NULL DEFAULT 'draft',
  currency TEXT NOT NULL,lines TEXT NOT NULL DEFAULT '[]',discount_kind TEXT NOT NULL DEFAULT 'none',
  discount_value INTEGER NOT NULL DEFAULT 0,tax_bps INTEGER NOT NULL DEFAULT 0,tax_label TEXT NOT NULL DEFAULT '',
  tax_inclusive INTEGER NOT NULL DEFAULT 0,subtotal_minor INTEGER NOT NULL DEFAULT 0,discount_minor INTEGER NOT NULL DEFAULT 0,
  tax_minor INTEGER NOT NULL DEFAULT 0,total_minor INTEGER NOT NULL DEFAULT 0,monthly_minor INTEGER NOT NULL DEFAULT 0,
  title TEXT NOT NULL DEFAULT '',scope TEXT NOT NULL DEFAULT '',timeline TEXT NOT NULL DEFAULT '',
  terms TEXT NOT NULL DEFAULT '',contract_text TEXT NOT NULL DEFAULT '',milestones TEXT NOT NULL DEFAULT '[]',
  valid_days INTEGER NOT NULL DEFAULT 14,valid_until TEXT,seller TEXT NOT NULL DEFAULT '{}',client TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,updated_at TEXT NOT NULL,sent_at TEXT,viewed_at TEXT,accepted_at TEXT,accepted_name TEXT,
  accepted_ip TEXT,accepted_via TEXT,declined_at TEXT,decline_reason TEXT,revoked_at TEXT);
 CREATE INDEX IF NOT EXISTS proposals_lead ON proposals(lead_id);
 CREATE INDEX IF NOT EXISTS proposals_status ON proposals(status,valid_until);
 CREATE TRIGGER IF NOT EXISTS proposals_frozen BEFORE UPDATE OF currency,lines,discount_kind,discount_value,tax_bps,tax_label,
  tax_inclusive,subtotal_minor,discount_minor,tax_minor,total_minor,monthly_minor,title,scope,timeline,terms,contract_text,
  milestones,seller,client,lead_id,token ON proposals WHEN OLD.status<>'draft'
  BEGIN SELECT RAISE(ABORT,'a sent proposal cannot be edited; duplicate it instead'); END;
 CREATE TRIGGER IF NOT EXISTS proposals_no_delete BEFORE DELETE ON proposals WHEN OLD.status<>'draft'
  BEGIN SELECT RAISE(ABORT,'only draft proposals can be deleted'); END;
 CREATE TABLE IF NOT EXISTS billing_counters(name TEXT PRIMARY KEY,next INTEGER NOT NULL);
 CREATE TRIGGER IF NOT EXISTS billing_counters_forward BEFORE UPDATE ON billing_counters WHEN NEW.next<=OLD.next
  BEGIN SELECT RAISE(ABORT,'numbers are never reused'); END;
 CREATE TRIGGER IF NOT EXISTS billing_counters_keep BEFORE DELETE ON billing_counters
  BEGIN SELECT RAISE(ABORT,'numbers are never reused'); END;
 CREATE TABLE IF NOT EXISTS invoices(
  id TEXT PRIMARY KEY,number TEXT UNIQUE,seq INTEGER UNIQUE,lead_id TEXT NOT NULL,proposal_id TEXT,
  kind TEXT NOT NULL DEFAULT 'standalone',label TEXT NOT NULL DEFAULT '',status TEXT NOT NULL DEFAULT 'draft',
  token TEXT NOT NULL UNIQUE,currency TEXT NOT NULL,lines TEXT NOT NULL DEFAULT '[]',discount_kind TEXT NOT NULL DEFAULT 'none',
  discount_value INTEGER NOT NULL DEFAULT 0,tax_bps INTEGER NOT NULL DEFAULT 0,tax_label TEXT NOT NULL DEFAULT '',
  tax_inclusive INTEGER NOT NULL DEFAULT 0,subtotal_minor INTEGER NOT NULL DEFAULT 0,discount_minor INTEGER NOT NULL DEFAULT 0,
  tax_minor INTEGER NOT NULL DEFAULT 0,total_minor INTEGER NOT NULL DEFAULT 0,fixed_amounts INTEGER NOT NULL DEFAULT 0,
  paid_minor INTEGER NOT NULL DEFAULT 0,credited_minor INTEGER NOT NULL DEFAULT 0,seller TEXT NOT NULL DEFAULT '{}',
  client TEXT NOT NULL DEFAULT '{}',notes TEXT NOT NULL DEFAULT '',payment_link TEXT NOT NULL DEFAULT '',
  payment_instructions TEXT NOT NULL DEFAULT '',issue_date TEXT,due_date TEXT,link_expires TEXT,
  created_at TEXT NOT NULL,updated_at TEXT NOT NULL,issued_at TEXT,paid_at TEXT,voided_at TEXT,void_reason TEXT NOT NULL DEFAULT '');
 CREATE INDEX IF NOT EXISTS invoices_lead ON invoices(lead_id);
 CREATE INDEX IF NOT EXISTS invoices_proposal ON invoices(proposal_id);
 CREATE INDEX IF NOT EXISTS invoices_status ON invoices(status,due_date);
 CREATE TRIGGER IF NOT EXISTS invoices_frozen BEFORE UPDATE OF number,seq,lead_id,proposal_id,kind,currency,lines,
  discount_kind,discount_value,tax_bps,tax_label,tax_inclusive,subtotal_minor,discount_minor,tax_minor,total_minor,
  seller,client,issue_date,due_date,issued_at,token,fixed_amounts ON invoices WHEN OLD.status<>'draft'
  BEGIN SELECT RAISE(ABORT,'an issued invoice is immutable; use a credit note or void it'); END;
 CREATE TRIGGER IF NOT EXISTS invoices_no_delete BEFORE DELETE ON invoices WHEN OLD.status<>'draft'
  BEGIN SELECT RAISE(ABORT,'only draft invoices can be deleted'); END;
 CREATE TABLE IF NOT EXISTS payments(
  id TEXT PRIMARY KEY,invoice_id TEXT NOT NULL,amount_minor INTEGER NOT NULL CHECK(amount_minor>0),
  method TEXT NOT NULL DEFAULT 'other',reference TEXT NOT NULL DEFAULT '',paid_on TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS payments_invoice ON payments(invoice_id);
 CREATE TRIGGER IF NOT EXISTS payments_no_update BEFORE UPDATE ON payments BEGIN SELECT RAISE(ABORT,'payments are append-only'); END;
 CREATE TRIGGER IF NOT EXISTS payments_no_delete BEFORE DELETE ON payments BEGIN SELECT RAISE(ABORT,'payments are append-only'); END;
 CREATE TABLE IF NOT EXISTS credit_notes(
  id TEXT PRIMARY KEY,number TEXT NOT NULL UNIQUE,seq INTEGER NOT NULL UNIQUE,invoice_id TEXT NOT NULL,
  amount_minor INTEGER NOT NULL CHECK(amount_minor>0),reason TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS credit_notes_invoice ON credit_notes(invoice_id);
 CREATE TRIGGER IF NOT EXISTS credit_notes_no_update BEFORE UPDATE ON credit_notes BEGIN SELECT RAISE(ABORT,'credit notes are append-only'); END;
 CREATE TRIGGER IF NOT EXISTS credit_notes_no_delete BEFORE DELETE ON credit_notes BEGIN SELECT RAISE(ABORT,'credit notes are append-only'); END;
 CREATE TABLE IF NOT EXISTS recurring_plans(
  id TEXT PRIMARY KEY,lead_id TEXT NOT NULL,proposal_id TEXT,description TEXT NOT NULL,amount_minor INTEGER NOT NULL,
  currency TEXT NOT NULL,next_due TEXT NOT NULL,active INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS recurring_due ON recurring_plans(active,next_due);
 CREATE TABLE IF NOT EXISTS billing_events(
  id INTEGER PRIMARY KEY AUTOINCREMENT,ts TEXT NOT NULL,entity TEXT NOT NULL,entity_id TEXT NOT NULL,
  action TEXT NOT NULL,detail TEXT NOT NULL DEFAULT '');
 CREATE INDEX IF NOT EXISTS billing_events_entity ON billing_events(entity,entity_id);
 CREATE TRIGGER IF NOT EXISTS billing_events_no_update BEFORE UPDATE ON billing_events BEGIN SELECT RAISE(ABORT,'billing_events is append-only'); END;
 CREATE TRIGGER IF NOT EXISTS billing_events_no_delete BEFORE DELETE ON billing_events BEGIN SELECT RAISE(ABORT,'billing_events is append-only'); END;`);
    },
  },
  {
    version: 80,
    name: "delivery: projects, checklists, milestones, files, revisions, approvals, messages, portal links, testimonials, referrals",
    up(d) {
      d.exec(deliverySchema);
    },
  },
];

export const latest = migrations[migrations.length - 1].version;

export function schemaVersion(d: DatabaseSync) {
  const row = d
    .prepare("SELECT value FROM studio_settings WHERE name='schema_version'")
    .get() as { value: string } | undefined;
  return row ? Number(row.value) || 0 : 0;
}

/**
 * Brings the database to the latest schema. `file` is the on-disk path, used to
 * take a consistent backup (VACUUM INTO) before the first migration of an
 * existing database. Each migration runs in its own transaction.
 */
export function migrate(d: DatabaseSync, file?: string, existed = false) {
  let current = schemaVersion(d);
  if (current >= latest) return current;
  const backup = file && `${file}.bak-${current}`;
  if (backup && existed && !existsSync(backup)) {
    d.exec(`VACUUM INTO '${backup.replaceAll("'", "''")}'`);
  }
  for (const m of migrations) {
    if (m.version <= current) continue;
    d.exec("BEGIN IMMEDIATE");
    try {
      m.up(d);
      d.prepare(
        "INSERT INTO studio_settings(name,value) VALUES('schema_version',?) ON CONFLICT(name) DO UPDATE SET value=excluded.value",
      ).run(String(m.version));
      d.exec("COMMIT");
    } catch (e) {
      d.exec("ROLLBACK");
      throw e;
    }
    current = m.version;
  }
  return current;
}
