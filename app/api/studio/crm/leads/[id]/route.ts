import { z } from "zod";
import { operator } from "../../../../../../lib/studio/auth";
import { limited, localPost } from "../../../../../../lib/studio/http";
import { fail, json } from "../../../../../../lib/studio/api/common";
import { originOf } from "../../../../../../lib/studio/api/route";
import { leadCrm, leadCrmOp } from "../../../../../../lib/studio/crm/api";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(r: Request, { params }: Ctx) {
  if (!operator(r)) return json({}, 401);
  try {
    return json(leadCrm(z.uuid().parse((await params).id), originOf(r)));
  } catch (e) {
    return fail(e);
  }
}

export async function POST(r: Request, { params }: Ctx) {
  if (!operator(r)) return json({}, 401);
  try {
    localPost(r);
    const id = z.uuid().parse((await params).id);
    leadCrmOp(id, await (await limited(r, 20_000)).json());
    return json(leadCrm(id, originOf(r)));
  } catch (e) {
    return fail(e);
  }
}
