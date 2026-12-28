import { z } from "zod";
import { MAX_MINOR } from "./money";

export const lineInput = z.object({
  id: z.string().max(60).optional(),
  kind: z.enum(["package", "addon", "maintenance", "custom"]),
  package_id: z.string().max(60).optional(),
  description: z.string().trim().min(1).max(200),
  qty: z.number().int().min(1).max(10_000),
  unit_minor: z.number().int().min(0).max(MAX_MINOR),
  interval: z.enum(["", "month"]).default(""),
});
export type ProposalLine = z.output<typeof lineInput> & { id: string };
export type Party = { name: string; address?: string; email?: string; taxId?: string; contact?: string };
