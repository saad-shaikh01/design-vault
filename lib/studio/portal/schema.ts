/** SQL for migration 80 (P15 delivery and client portal). Kept apart so the migration list stays short. */
export const deliverySchema = `
 CREATE TABLE IF NOT EXISTS projects(
  id TEXT PRIMARY KEY,lead_id TEXT NOT NULL,proposal_id TEXT,name TEXT NOT NULL,package_name TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'brief',revision_cap INTEGER NOT NULL DEFAULT 2,preview_url TEXT NOT NULL DEFAULT '',
  brief TEXT NOT NULL DEFAULT '{}',created_at TEXT NOT NULL,updated_at TEXT NOT NULL,delivered_at TEXT,closed_at TEXT);
 CREATE INDEX IF NOT EXISTS projects_lead ON projects(lead_id);
 CREATE TABLE IF NOT EXISTS project_checklist(
  id TEXT PRIMARY KEY,project_id TEXT NOT NULL,kind TEXT NOT NULL,label TEXT NOT NULL,hint TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',note TEXT NOT NULL DEFAULT '',position INTEGER NOT NULL DEFAULT 0,provided_at TEXT);
 CREATE INDEX IF NOT EXISTS project_checklist_p ON project_checklist(project_id,kind,position);
 CREATE TABLE IF NOT EXISTS project_milestones(
  id TEXT PRIMARY KEY,project_id TEXT NOT NULL,title TEXT NOT NULL,due_date TEXT,done_at TEXT,position INTEGER NOT NULL DEFAULT 0);
 CREATE INDEX IF NOT EXISTS project_milestones_p ON project_milestones(project_id,position);
 CREATE TABLE IF NOT EXISTS project_files(
  id TEXT PRIMARY KEY,project_id TEXT NOT NULL,direction TEXT NOT NULL,checklist_id TEXT,name TEXT NOT NULL,
  storage_key TEXT NOT NULL UNIQUE,mime TEXT NOT NULL,size INTEGER NOT NULL,sha256 TEXT NOT NULL,
  created_at TEXT NOT NULL,released_at TEXT,deleted_at TEXT);
 CREATE INDEX IF NOT EXISTS project_files_p ON project_files(project_id,direction);
 CREATE TABLE IF NOT EXISTS project_revisions(
  id TEXT PRIMARY KEY,project_id TEXT NOT NULL,seq INTEGER NOT NULL,title TEXT NOT NULL,detail TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'requested',created_at TEXT NOT NULL,resolved_at TEXT,
  UNIQUE(project_id,seq));
 CREATE TABLE IF NOT EXISTS project_approvals(
  id TEXT PRIMARY KEY,project_id TEXT NOT NULL,title TEXT NOT NULL,detail TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',requested_at TEXT NOT NULL,decided_at TEXT,decided_name TEXT NOT NULL DEFAULT '',
  comment TEXT NOT NULL DEFAULT '');
 CREATE INDEX IF NOT EXISTS project_approvals_p ON project_approvals(project_id);
 CREATE TABLE IF NOT EXISTS project_messages(
  id TEXT PRIMARY KEY,project_id TEXT NOT NULL,sender TEXT NOT NULL,body TEXT NOT NULL,created_at TEXT NOT NULL,read_at TEXT);
 CREATE INDEX IF NOT EXISTS project_messages_p ON project_messages(project_id,created_at);
 CREATE TABLE IF NOT EXISTS portal_links(
  id TEXT PRIMARY KEY,project_id TEXT NOT NULL,token_hash TEXT NOT NULL UNIQUE,label TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,expires_at TEXT NOT NULL,revoked_at TEXT,last_opened_at TEXT,opens INTEGER NOT NULL DEFAULT 0);
 CREATE INDEX IF NOT EXISTS portal_links_p ON portal_links(project_id);
 CREATE TABLE IF NOT EXISTS project_events(
  id INTEGER PRIMARY KEY AUTOINCREMENT,project_id TEXT NOT NULL,ts TEXT NOT NULL,actor TEXT NOT NULL,action TEXT NOT NULL,detail TEXT NOT NULL DEFAULT '');
 CREATE INDEX IF NOT EXISTS project_events_p ON project_events(project_id,id);
 CREATE TRIGGER IF NOT EXISTS project_events_no_update BEFORE UPDATE ON project_events BEGIN SELECT RAISE(ABORT,'project_events is append-only'); END;
 CREATE TRIGGER IF NOT EXISTS project_events_no_delete BEFORE DELETE ON project_events BEGIN SELECT RAISE(ABORT,'project_events is append-only'); END;
 CREATE TABLE IF NOT EXISTS testimonials(
  id TEXT PRIMARY KEY,project_id TEXT NOT NULL UNIQUE,status TEXT NOT NULL DEFAULT 'requested',review_url TEXT NOT NULL DEFAULT '',
  text TEXT NOT NULL DEFAULT '',author TEXT NOT NULL DEFAULT '',may_publish INTEGER NOT NULL DEFAULT 0,
  requested_at TEXT NOT NULL,received_at TEXT);
 CREATE TABLE IF NOT EXISTS referrals(
  id TEXT PRIMARY KEY,referrer_lead_id TEXT NOT NULL,project_id TEXT,name TEXT NOT NULL,business TEXT NOT NULL DEFAULT '',
  contact TEXT NOT NULL DEFAULT '',note TEXT NOT NULL DEFAULT '',status TEXT NOT NULL DEFAULT 'pending',lead_id TEXT,created_at TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS referrals_referrer ON referrals(referrer_lead_id);
 CREATE TABLE IF NOT EXISTS package_revision_caps(package_id TEXT PRIMARY KEY,cap INTEGER NOT NULL);`;
