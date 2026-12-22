import { z } from "zod";
import { operator } from "../../../../../lib/studio/auth";
import { limited, localPost } from "../../../../../lib/studio/http";
import { fail, json } from "../../../../../lib/studio/api/common";
import { references } from "../../../../../lib/studio/generate";
import { settingsState } from "../../../../../lib/studio/api/settings";
import { usageState } from "../../../../../lib/studio/api/usage";
import {
  addTask,
  deleteTask,
  saveTags,
  setTask,
  workspace,
} from "../../../../../lib/studio/api/workspace";

type Ctx = { params: Promise<{ id: string }> };

const payload = (id: string) => ({
  ...workspace(id),
  references,
  ...settingsState(),
  ...usageState(),
});

/** Lead workspace payload: the lead, its merged timeline and tasks, plus provider settings. */
export async function GET(r: Request, { params }: Ctx) {
  if (!operator(r)) return json({}, 401);
  try {
    return json(payload(z.uuid().parse((await params).id)));
  } catch (e) {
    return fail(e);
  }
}

/** Task and tag operations: addTask, toggleTask, deleteTask, tags. */
export async function POST(r: Request, { params }: Ctx) {
  if (!operator(r)) return json({}, 401);
  try {
    localPost(r);
    const id = z.uuid().parse((await params).id);
    const b = await (await limited(r, 20_000)).json();
    if (b.op === "addTask") addTask(id, b);
    else if (b.op === "toggleTask")
      setTask(id, z.uuid().parse(b.taskId), z.boolean().parse(b.done));
    else if (b.op === "deleteTask") deleteTask(id, z.uuid().parse(b.taskId));
    else if (b.op === "tags") saveTags(id, b.version, b.tags);
    else throw Error("Action unavailable");
    return json(payload(id));
  } catch (e) {
    return fail(e);
  }
}
