import { operator } from "../../../../lib/studio/auth";
import { fail, json } from "../../../../lib/studio/api/common";
import { dashboard } from "../../../../lib/studio/api/dashboard";

export async function GET(r: Request) {
  if (!operator(r)) return json({}, 401);
  try {
    return json(dashboard());
  } catch (e) {
    return fail(e);
  }
}
