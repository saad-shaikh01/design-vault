import { portalGet, portalPost } from "../../../../lib/studio/portal/public";

type Context = { params: Promise<{ token: string; part?: string[] }> };
export async function GET(req: Request, ctx: Context) {
  const { token, part = [] } = await ctx.params;
  return portalGet(req, token, part);
}
export async function POST(req: Request, ctx: Context) {
  const { token, part = [] } = await ctx.params;
  return portalPost(req, token, part);
}
