import type { DatabaseSync } from "node:sqlite";
import { existsSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { rebuildIndex } from "./index-sync";
import { deliverySchema } from "./portal/schema";
import { defaultTemplates, lastNote } from "./messaging/defaults";

type Migration = {
  version: number;
  name: string;
  up: (d: DatabaseSync) => void;
};

/**
 * Idempotent migrations. Never drop columns or rewrite leads.body, never edit an applied body.
 * Version ranges are reserved per phase (1-8 foundations chain, 20 P10, 30 P11, 40 P14, 50 P12, 60 P13,
 * 70-72 P18, 80 P15, 90 P16, 100 P17), so they are NOT a single ordered line: the runner records every
 * applied version in `schema_migrations` and runs whatever is missing, in ascending order.
 */
const declared: Migration[] = [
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
    version: 8,
    name: "replies and inbox: threading, classification, delivery events, webhook idempotency",
    up(d) {
      const has = (t: string, c: string) =>
        (d.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).some((x) => x.name === c);
      const add = (t: string, c: string, def: string) => {
        if (!has(t, c)) d.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${def}`);
      };
      // rfc_id: RFC 5322 Message-ID without <>; parent_id: the message this one answers; thread_id: root message
      add("messages", "rfc_id", "TEXT");
      add("messages", "parent_id", "TEXT");
      add("messages", "thread_id", "TEXT");
      add("messages", "in_reply_to", "TEXT");
      add("messages", "from_addr", "TEXT");
      add("messages", "source", "TEXT");
      add("messages", "classification", "TEXT");
      add("messages", "optout_flag", "INTEGER NOT NULL DEFAULT 0");
      add("messages", "outcome", "TEXT");
      add("messages", "answered_at", "TEXT");
      add("messages", "received_at", "TEXT");
      add("messages", "delivery", "TEXT");
      add("messages", "delivery_at", "TEXT");
      d.exec(`
 CREATE INDEX IF NOT EXISTS messages_rfc ON messages(rfc_id);
 CREATE INDEX IF NOT EXISTS messages_provider_id ON messages(provider_id);
 CREATE INDEX IF NOT EXISTS messages_thread ON messages(thread_id);
 CREATE INDEX IF NOT EXISTS messages_inbox ON messages(kind,status,created_at);
 CREATE UNIQUE INDEX IF NOT EXISTS messages_inbound_once ON messages(source,rfc_id) WHERE kind='reply' AND rfc_id IS NOT NULL AND source IS NOT NULL;
 CREATE TABLE IF NOT EXISTS webhook_events(
  id TEXT PRIMARY KEY,source TEXT NOT NULL,type TEXT NOT NULL DEFAULT '',ts TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS inbox_unmatched(
  id TEXT PRIMARY KEY,ts TEXT NOT NULL,source TEXT NOT NULL,channel TEXT NOT NULL,from_addr TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL DEFAULT '',body TEXT NOT NULL DEFAULT '',rfc_id TEXT,dismissed INTEGER NOT NULL DEFAULT 0);
 CREATE UNIQUE INDEX IF NOT EXISTS inbox_unmatched_once ON inbox_unmatched(source,rfc_id) WHERE rfc_id IS NOT NULL;`);
    },
  },
  {
    version: 70,
    name: "team: users, sessions, invitations and the audit log",
    up(d) {
      d.exec(`
 CREATE TABLE IF NOT EXISTS users(
  id TEXT PRIMARY KEY,email TEXT NOT NULL UNIQUE COLLATE NOCASE,name TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL CHECK(role IN ('sales','viewer')),password_hash TEXT NOT NULL,
  disabled INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL,created_by TEXT NOT NULL DEFAULT '',
  last_login_at TEXT,prefs TEXT NOT NULL DEFAULT '{}');
 CREATE TABLE IF NOT EXISTS sessions(
  id TEXT PRIMARY KEY,user_id TEXT NOT NULL,csrf_hash TEXT NOT NULL,created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,expires_at TEXT NOT NULL,revoked_at TEXT,ip TEXT NOT NULL DEFAULT '',ua TEXT NOT NULL DEFAULT '');
 CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
 CREATE TABLE IF NOT EXISTS invitations(
  id TEXT PRIMARY KEY,token_hash TEXT NOT NULL UNIQUE,email TEXT NOT NULL,role TEXT NOT NULL CHECK(role IN ('sales','viewer')),
  created_by TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL,expires_at TEXT NOT NULL,used_at TEXT,used_by TEXT,revoked_at TEXT);
 CREATE TABLE IF NOT EXISTS audit_log(
  id INTEGER PRIMARY KEY AUTOINCREMENT,ts TEXT NOT NULL,actor_id TEXT NOT NULL DEFAULT '',actor_name TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT '',action TEXT NOT NULL,target TEXT NOT NULL DEFAULT '',detail TEXT NOT NULL DEFAULT '',ip TEXT NOT NULL DEFAULT '');
 CREATE INDEX IF NOT EXISTS audit_log_ts ON audit_log(ts);
 CREATE INDEX IF NOT EXISTS audit_log_actor ON audit_log(actor_id,ts);
 CREATE TRIGGER IF NOT EXISTS audit_log_no_update BEFORE UPDATE ON audit_log
  BEGIN SELECT RAISE(ABORT,'audit_log is append-only'); END;
 CREATE TRIGGER IF NOT EXISTS audit_log_no_delete BEFORE DELETE ON audit_log
  BEGIN SELECT RAISE(ABORT,'audit_log is append-only'); END;`);
    },
  },
  {
    version: 71,
    name: "integrations: API keys, outgoing webhooks and their delivery queue",
    up(d) {
      d.exec(`
 CREATE TABLE IF NOT EXISTS api_keys(
  id TEXT PRIMARY KEY,name TEXT NOT NULL,secret_hash TEXT NOT NULL,scopes TEXT NOT NULL DEFAULT '[]',
  created_by TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL,expires_at TEXT,last_used_at TEXT,revoked_at TEXT);
 CREATE TABLE IF NOT EXISTS webhook_endpoints(
  id TEXT PRIMARY KEY,url TEXT NOT NULL,events TEXT NOT NULL DEFAULT '[]',active INTEGER NOT NULL DEFAULT 1,
  secret_version INTEGER NOT NULL DEFAULT 1,secret_hash TEXT NOT NULL,created_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,disabled_reason TEXT NOT NULL DEFAULT '');
 CREATE TABLE IF NOT EXISTS webhook_deliveries(
  id TEXT PRIMARY KEY,endpoint_id TEXT NOT NULL,event_id TEXT NOT NULL,type TEXT NOT NULL,payload TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',attempts INTEGER NOT NULL DEFAULT 0,next_attempt_at TEXT NOT NULL,
  last_status INTEGER,last_error TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL,delivered_at TEXT);
 CREATE INDEX IF NOT EXISTS webhook_deliveries_due ON webhook_deliveries(status,next_attempt_at);
 CREATE INDEX IF NOT EXISTS webhook_deliveries_endpoint ON webhook_deliveries(endpoint_id,created_at);`);
    },
  },
  {
    version: 72,
    name: "off-site backup runs",
    up(d) {
      d.exec(`
 CREATE TABLE IF NOT EXISTS backup_runs(
  id INTEGER PRIMARY KEY AUTOINCREMENT,ts TEXT NOT NULL,target TEXT NOT NULL,name TEXT NOT NULL DEFAULT '',
  bytes INTEGER NOT NULL DEFAULT 0,sha256 TEXT NOT NULL DEFAULT '',status TEXT NOT NULL,verified INTEGER NOT NULL DEFAULT 0,
  detail TEXT NOT NULL DEFAULT '');`);
    },
  },
  {
    version: 50,
    name: "notifications: in-app centre and per-channel deliveries",
    up(d) {
      d.exec(`
 CREATE TABLE IF NOT EXISTS notifications(
  id TEXT PRIMARY KEY,ts TEXT NOT NULL,type TEXT NOT NULL,title TEXT NOT NULL,body TEXT NOT NULL DEFAULT '',
  lead_id TEXT,link TEXT NOT NULL DEFAULT '',in_app INTEGER NOT NULL DEFAULT 1,read_at TEXT,dedupe_key TEXT);
 CREATE UNIQUE INDEX IF NOT EXISTS notifications_dedupe ON notifications(dedupe_key) WHERE dedupe_key IS NOT NULL;
 CREATE INDEX IF NOT EXISTS notifications_feed ON notifications(in_app,read_at,ts);
 CREATE TABLE IF NOT EXISTS notification_deliveries(
  id INTEGER PRIMARY KEY AUTOINCREMENT,notification_id TEXT NOT NULL,channel TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',attempts INTEGER NOT NULL DEFAULT 0,ts TEXT NOT NULL,error TEXT);
 CREATE INDEX IF NOT EXISTS notification_deliveries_status ON notification_deliveries(status,channel);`);
    },
  },
  {
    // P13 AI assistance: one row per assist request (no prompt or lead text is stored)
    version: 60,
    name: "assist-log",
    up(d) {
      d.exec(`
 CREATE TABLE IF NOT EXISTS assist_log(
  id TEXT PRIMARY KEY,ts TEXT NOT NULL,month TEXT NOT NULL,lead_id TEXT NOT NULL DEFAULT '',kind TEXT NOT NULL,
  provider TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'started',est_cost REAL,input_chars INTEGER NOT NULL DEFAULT 0);
 CREATE INDEX IF NOT EXISTS assist_log_month ON assist_log(month,provider);`);
    },
  },
  // P16 owns versions 90-99 (P13 60-69, P18 70-79, P15 80-89)
  {
    version: 90,
    name: "crm depth: contacts, tag colours, custom fields, call/meeting log, merge audit",
    up(d) {
      const has = (t: string, c: string) =>
        (d.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).some((x) => x.name === c);
      const add = (t: string, c: string, def: string) => {
        if (!has(t, c)) d.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${def}`);
      };
      add("tasks", "kind", "TEXT NOT NULL DEFAULT 'task'");
      add("tasks", "due_time", "TEXT NOT NULL DEFAULT ''");
      add("tasks", "contact_id", "TEXT");
      add("tasks", "note", "TEXT NOT NULL DEFAULT ''");
      add("tasks", "created_at", "TEXT NOT NULL DEFAULT ''");
      d.exec(`
 CREATE TABLE IF NOT EXISTS contacts(
  id TEXT PRIMARY KEY,lead_id TEXT NOT NULL,name TEXT NOT NULL,role TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',phone TEXT NOT NULL DEFAULT '',best_channel TEXT NOT NULL DEFAULT '',
  timezone TEXT NOT NULL DEFAULT '',is_primary INTEGER NOT NULL DEFAULT 0,note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS contacts_lead ON contacts(lead_id);
 CREATE TABLE IF NOT EXISTS tag_defs(
  key TEXT PRIMARY KEY,name TEXT NOT NULL,colour TEXT NOT NULL DEFAULT 'slate',created_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS field_defs(
  id TEXT PRIMARY KEY,name TEXT NOT NULL,kind TEXT NOT NULL,options TEXT NOT NULL DEFAULT '[]',
  position INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS field_values(
  lead_id TEXT NOT NULL,field_id TEXT NOT NULL,value TEXT NOT NULL,PRIMARY KEY(lead_id,field_id));
 CREATE INDEX IF NOT EXISTS field_values_lookup ON field_values(field_id,value);
 CREATE TABLE IF NOT EXISTS interactions(
  id TEXT PRIMARY KEY,lead_id TEXT NOT NULL,contact_id TEXT,kind TEXT NOT NULL,ts TEXT NOT NULL,
  outcome TEXT NOT NULL DEFAULT '',duration_min INTEGER NOT NULL DEFAULT 0,title TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS interactions_lead ON interactions(lead_id,ts);
 CREATE TABLE IF NOT EXISTS merge_log(
  id TEXT PRIMARY KEY,ts TEXT NOT NULL,kind TEXT NOT NULL,primary_id TEXT NOT NULL,secondary_id TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',snapshot TEXT NOT NULL,post_version INTEGER NOT NULL DEFAULT 0,undone_at TEXT);
 CREATE TABLE IF NOT EXISTS lead_aliases(old_id TEXT PRIMARY KEY,new_id TEXT NOT NULL,created_at TEXT NOT NULL);`);
    },
  },
  {
    version: 100,
    name: "compliance and data rights: consent records, erasure tombstones, audit log",
    up(d) {
      d.exec(`
 CREATE TABLE IF NOT EXISTS consent_records(
  lead_id TEXT PRIMARY KEY,source TEXT NOT NULL DEFAULT '',basis TEXT NOT NULL DEFAULT '',basis_note TEXT NOT NULL DEFAULT '',
  jurisdiction TEXT NOT NULL DEFAULT '',collected_at TEXT NOT NULL DEFAULT '',updated_at TEXT NOT NULL DEFAULT '');
 CREATE TABLE IF NOT EXISTS consent_log(
  id INTEGER PRIMARY KEY AUTOINCREMENT,lead_id TEXT NOT NULL,ts TEXT NOT NULL,event TEXT NOT NULL,detail TEXT NOT NULL DEFAULT '');
 CREATE INDEX IF NOT EXISTS consent_log_lead ON consent_log(lead_id,ts);
 CREATE TABLE IF NOT EXISTS tombstones(hash TEXT PRIMARY KEY,kind TEXT NOT NULL,created_at TEXT NOT NULL,request_id TEXT NOT NULL DEFAULT '');
 CREATE TABLE IF NOT EXISTS compliance_audit(
  id INTEGER PRIMARY KEY AUTOINCREMENT,ts TEXT NOT NULL,action TEXT NOT NULL,lead_ref TEXT NOT NULL DEFAULT '',detail TEXT NOT NULL DEFAULT '{}');
 CREATE TRIGGER IF NOT EXISTS compliance_audit_no_update BEFORE UPDATE ON compliance_audit
  BEGIN SELECT RAISE(ABORT,'compliance_audit is append-only'); END;
 CREATE TRIGGER IF NOT EXISTS compliance_audit_no_delete BEFORE DELETE ON compliance_audit
  BEGIN SELECT RAISE(ABORT,'compliance_audit is append-only'); END;
 CREATE TABLE IF NOT EXISTS checklist_acks(sequence_id TEXT PRIMARY KEY,acked_at TEXT NOT NULL,items TEXT NOT NULL DEFAULT '');`);
      d.prepare("INSERT OR IGNORE INTO studio_settings(name,value) VALUES('compliance_salt',?)").run(randomBytes(32).toString("hex"));
    },
  },
  {
    version: 20,
    name: "sourcing: review queue, saved searches, run log, robots cache, dismissed duplicates",
    up(d) {
      d.exec(`
 CREATE TABLE IF NOT EXISTS sourcing_candidates(
  id TEXT PRIMARY KEY,batch TEXT NOT NULL DEFAULT '',source TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',profile TEXT NOT NULL,note TEXT NOT NULL DEFAULT '',
  search_id TEXT,lead_id TEXT,created_at TEXT NOT NULL,decided_at TEXT);
 CREATE INDEX IF NOT EXISTS sourcing_candidates_status ON sourcing_candidates(status,created_at,id);
 CREATE INDEX IF NOT EXISTS sourcing_candidates_search ON sourcing_candidates(search_id);
 CREATE TABLE IF NOT EXISTS saved_searches(
  id TEXT PRIMARY KEY,name TEXT NOT NULL,industry TEXT NOT NULL,city TEXT NOT NULL,
  rating REAL NOT NULL DEFAULT 0,reviews INTEGER NOT NULL DEFAULT 0,missing INTEGER NOT NULL DEFAULT 0,
  interval_days INTEGER NOT NULL DEFAULT 7,active INTEGER NOT NULL DEFAULT 1,
  last_run_at TEXT,next_run_at TEXT,last_status TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS saved_searches_due ON saved_searches(active,next_run_at);
 CREATE TABLE IF NOT EXISTS search_runs(
  id INTEGER PRIMARY KEY AUTOINCREMENT,search_id TEXT NOT NULL,ts TEXT NOT NULL,
  found INTEGER NOT NULL DEFAULT 0,added INTEGER NOT NULL DEFAULT 0,skipped INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL,detail TEXT NOT NULL DEFAULT '');
 CREATE INDEX IF NOT EXISTS search_runs_search ON search_runs(search_id,ts);
 CREATE TABLE IF NOT EXISTS robots_cache(host TEXT PRIMARY KEY,body TEXT NOT NULL,status INTEGER NOT NULL,fetched_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS duplicates_dismissed(pair TEXT PRIMARY KEY,created_at TEXT NOT NULL);`);
    },
  },
  {
    version: 30,
    name: "p11 pitch analytics, link options and demo deploys",
    up(d) {
      d.exec(`
 CREATE TABLE IF NOT EXISTS pitch_events(
  id INTEGER PRIMARY KEY AUTOINCREMENT,lead_id TEXT NOT NULL,token TEXT NOT NULL,ts TEXT NOT NULL,
  kind TEXT NOT NULL,section TEXT NOT NULL DEFAULT '',value INTEGER NOT NULL DEFAULT 0,visitor TEXT NOT NULL DEFAULT '');
 CREATE INDEX IF NOT EXISTS pitch_events_lead ON pitch_events(lead_id,ts);
 CREATE INDEX IF NOT EXISTS pitch_events_token ON pitch_events(token,kind,visitor,ts);
 CREATE TABLE IF NOT EXISTS pitch_options(
  lead_id TEXT PRIMARY KEY,pw_hash TEXT NOT NULL DEFAULT '',pw_salt TEXT NOT NULL DEFAULT '',
  video_url TEXT NOT NULL DEFAULT '',video_file TEXT NOT NULL DEFAULT '',video_name TEXT NOT NULL DEFAULT '',
  video_size INTEGER NOT NULL DEFAULT 0,updated_at TEXT NOT NULL DEFAULT '');
 CREATE TABLE IF NOT EXISTS pitch_alerts(
  id INTEGER PRIMARY KEY AUTOINCREMENT,lead_id TEXT NOT NULL,ts TEXT NOT NULL,kind TEXT NOT NULL,
  text TEXT NOT NULL,read_at TEXT);
 CREATE INDEX IF NOT EXISTS pitch_alerts_lead ON pitch_alerts(lead_id,ts);
 CREATE TABLE IF NOT EXISTS demo_deploys(
  id TEXT PRIMARY KEY,lead_id TEXT NOT NULL,provider TEXT NOT NULL,slug TEXT NOT NULL UNIQUE,
  ref TEXT NOT NULL DEFAULT '',url TEXT NOT NULL DEFAULT '',status TEXT NOT NULL DEFAULT 'live',
  expires_at INTEGER NOT NULL,created_at TEXT NOT NULL,revoked_at TEXT,files INTEGER NOT NULL DEFAULT 0,
  bytes INTEGER NOT NULL DEFAULT 0,note TEXT NOT NULL DEFAULT '');
 CREATE INDEX IF NOT EXISTS demo_deploys_lead ON demo_deploys(lead_id,status);`);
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

/** Every migration, ascending by version. */
export const migrations: Migration[] = [...declared].sort((a, b) => a.version - b.version);
for (let i = 1; i < migrations.length; i++)
  if (migrations[i].version === migrations[i - 1].version) throw new Error(`Duplicate migration version ${migrations[i].version}`);

export const latest = migrations[migrations.length - 1].version;

const LEDGER = `CREATE TABLE IF NOT EXISTS schema_migrations(
  version INTEGER PRIMARY KEY,name TEXT NOT NULL DEFAULT '',applied_at TEXT NOT NULL,backfilled INTEGER NOT NULL DEFAULT 0)`;

const legacyVersion = (d: DatabaseSync) => {
  try {
    const row = d.prepare("SELECT value FROM studio_settings WHERE name='schema_version'").get() as { value: string } | undefined;
    return row ? Number(row.value) || 0 : 0;
  } catch {
    return 0; // no studio_settings table yet: a brand new database
  }
};

/** Versions recorded in the ledger (empty when the table does not exist, e.g. a database from before this runner). */
export function appliedVersions(d: DatabaseSync): Set<number> {
  try {
    return new Set((d.prepare("SELECT version FROM schema_migrations").all() as { version: number }[]).map((r) => r.version));
  } catch {
    return new Set();
  }
}

/**
 * Highest schema version present. Combines the ledger with the old single `schema_version` marker, which is kept
 * up to date for older tools, health checks and backup files (so a newer-than-supported file is still recognised).
 */
export function schemaVersion(d: DatabaseSync) {
  return Math.max(legacyVersion(d), ...appliedVersions(d));
}

/** Migrations this database still has to run (read-only; works on a database opened read-only). */
export function pendingMigrations(d: DatabaseSync): Migration[] {
  const applied = appliedVersions(d);
  const old = legacyVersion(d);
  if (!applied.size && old) return migrations.filter((m) => !legacyApplied(m.version, old));
  return migrations.filter((m) => !applied.has(m.version));
}

/**
 * Which migrations a database that only has the old single `schema_version = old` must already have run.
 * The foundations chain 1-8 ran strictly in order, so everything up to min(old, 8) ran. Above that, every phase owns a
 * separate range, so only the block that holds `old` itself is known to be applied (for example 70-72 when old=72);
 * the ranges of sibling phases are NOT assumed and run now (all migrations are idempotent).
 */
function legacyApplied(version: number, old: number) {
  if (version <= Math.min(old, 8)) return true;
  if (old <= 8) return false;
  const block = Math.floor(old / 10) * 10;
  return version >= block && version <= old;
}

/**
 * Brings the database to the latest schema. `file` is the on-disk path, used to take a consistent backup
 * (VACUUM INTO) before the first migration of an existing database. Every missing migration runs in ascending
 * order, each in its own transaction together with its ledger row, so a failure leaves the earlier ones applied.
 * Returns the highest version present.
 */
export function migrate(d: DatabaseSync, file?: string, existed = false) {
  d.exec(LEDGER);
  const old = legacyVersion(d);
  if (!appliedVersions(d).size && old) {
    // database from the single-marker runner: record what that marker proves, then continue normally
    const stamp = new Date().toISOString();
    const ins = d.prepare("INSERT OR IGNORE INTO schema_migrations(version,name,applied_at,backfilled) VALUES(?,?,?,1)");
    d.exec("BEGIN IMMEDIATE");
    try {
      for (const m of migrations) if (legacyApplied(m.version, old)) ins.run(m.version, m.name, stamp);
      d.exec("COMMIT");
    } catch (e) {
      d.exec("ROLLBACK");
      throw e;
    }
  }
  const applied = appliedVersions(d);
  const todo = migrations.filter((m) => !applied.has(m.version));
  if (!todo.length) return schemaVersion(d);
  const backup = file && `${file}.bak-${schemaVersion(d)}`;
  if (backup && existed && !existsSync(backup)) {
    d.exec(`VACUUM INTO '${backup.replaceAll("'", "''")}'`);
  }
  for (const m of todo) {
    d.exec("BEGIN IMMEDIATE");
    try {
      m.up(d);
      d.prepare("INSERT INTO schema_migrations(version,name,applied_at) VALUES(?,?,?)").run(m.version, m.name, new Date().toISOString());
      d.prepare(
        "INSERT INTO studio_settings(name,value) VALUES('schema_version',?) ON CONFLICT(name) DO UPDATE SET value=MAX(CAST(value AS INTEGER),CAST(excluded.value AS INTEGER))",
      ).run(String(m.version));
      d.exec("COMMIT");
    } catch (e) {
      d.exec("ROLLBACK");
      throw e;
    }
  }
  return schemaVersion(d);
}
