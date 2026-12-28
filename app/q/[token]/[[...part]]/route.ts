import { proposalGet, proposalPost } from "../../../../lib/studio/billing/public";

type Context = { params: Promise<{ token: string; part?: string[] }> };
export async function GET(_req: Request, ctx: Context) {
  const { token, part = [] } = await ctx.params;
  return proposalGet(token, part);
}
export async function POST(req: Request, ctx: Context) {
  const { token, part = [] } = await ctx.params;
  return proposalPost(req, token, part);
}
