import { db, transaction } from "../store";
import { checkUpload, UploadError } from "./files";
import { fileStorage } from "./storage";
import { getPortalSettings } from "./settings";
import { checklistItem, getProject, newId, projectEvent, ID, type Actor } from "./projects";

export type ProjectFile = {
  id: string;
  project_id: string;
  direction: "client" | "studio";
  checklist_id: string | null;
  name: string;
  storage_key: string;
  mime: string;
  size: number;
  sha256: string;
  created_at: string;
  released_at: string | null;
  deleted_at: string | null;
};
const MAX_FILES = 60;
export const files = (projectId: string, direction?: "client" | "studio") =>
  db()
    .prepare(`SELECT * FROM project_files WHERE project_id=? AND deleted_at IS NULL ${direction ? "AND direction=?" : ""} ORDER BY created_at DESC,rowid DESC`)
    .all(...(direction ? [projectId, direction] : [projectId])) as ProjectFile[];
/** One file, only if it belongs to this project. */
export function fileOf(projectId: string, id: string) {
  if (!ID.test(id)) return undefined;
  return db().prepare("SELECT * FROM project_files WHERE id=? AND project_id=? AND deleted_at IS NULL").get(id, projectId) as ProjectFile | undefined;
}
/** Total request size worth reading for one upload: the file limit plus form overhead. */
export const uploadRequestLimit = () => getPortalSettings().maxUploadMb * 1_048_576 + 65_536;

export async function addFile(
  projectId: string,
  direction: "client" | "studio",
  upload: { name: string; data: Uint8Array; checklistId?: string | null },
  actor: Actor,
  now = new Date(),
) {
  const p = getProject(projectId);
  if (p.status === "closed") throw Error("This project is closed");
  const s = getPortalSettings();
  const checked = checkUpload(upload.name, upload.data, s.maxUploadMb * 1_048_576);
  const have = files(projectId, direction);
  if (have.length >= MAX_FILES) throw new UploadError("too_many", `A project can hold ${MAX_FILES} ${direction === "client" ? "uploaded" : "delivered"} files. Remove one first.`);
  if (direction === "client") {
    const total = have.reduce((n, f) => n + f.size, 0) + checked.size;
    if (total > s.maxProjectMb * 1_048_576) throw new UploadError("project_full", `This project has reached its ${s.maxProjectMb} MB upload space.`);
  }
  let checklistId: string | null = null;
  if (upload.checklistId) {
    const item = checklistItem(projectId, upload.checklistId);
    if (item.kind !== "asset") throw Error("Checklist item not found");
    checklistId = item.id;
  }
  await fileStorage().put(checked.key, upload.data);
  const id = newId();
  try {
    transaction(() => {
      db()
        .prepare("INSERT INTO project_files(id,project_id,direction,checklist_id,name,storage_key,mime,size,sha256,created_at,released_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)")
        .run(id, projectId, direction, checklistId, checked.name, checked.key, checked.mime, checked.size, checked.sha256, now.toISOString(), direction === "studio" && p.status === "delivered" ? now.toISOString() : null);
      if (checklistId)
        db().prepare("UPDATE project_checklist SET status='provided',provided_at=COALESCE(provided_at,?) WHERE id=? AND status<>'na'").run(now.toISOString(), checklistId);
      projectEvent(projectId, actor, direction === "client" ? "file uploaded" : "file added", `${checked.name} (${checked.size} bytes)`, now);
    });
  } catch (e) {
    await fileStorage().delete(checked.key);
    throw e;
  }
  return id;
}
export async function removeFile(projectId: string, id: string, now = new Date()) {
  const f = fileOf(projectId, id);
  if (!f) throw Error("File not found");
  db().prepare("UPDATE project_files SET deleted_at=? WHERE id=?").run(now.toISOString(), id);
  await fileStorage().delete(f.storage_key);
  projectEvent(projectId, "owner", "file removed", f.name, now);
}
export const readFile = (f: ProjectFile) => fileStorage().get(f.storage_key);
