import { verify } from "./verify";
import { frames } from "./frames";
import { z } from "zod";
import { brief, plan, feedback, json, examples } from "./plan";
import { processShots } from "./assets";
import { audit, gate } from "./audit";
async function run([cmd, file, ...args]: string[]) {
  switch (cmd) {
    case "frames":
      return frames(file, args[0]);
    case "prefer":
    case "avoid":
      return feedback(cmd, [file, ...args].join(" "));
    case "examples":
      return examples([file, ...args].join(" "));
    case "plan":
    case "start":
      return plan(brief.parse(json(file)), cmd === "start");
    case "assets": {
      const id = z
        .string()
        .regex(/^[A-Z]{3}-\d{3,}$/)
        .parse(args[0]);
      await processShots(
        file,
        "public/templates/" + id,
        args[1] === "--generate",
      );
      return { id, complete: true };
    }
    case "verify":
      return verify(
        brief.parse(json(file)),
        z.coerce
          .number()
          .int()
          .min(1024)
          .max(65535)
          .parse(args[0] ?? 3421),
      );
    case "audit":
      return audit(
        brief.parse(json(file)),
        z.coerce
          .number()
          .int()
          .min(1)
          .max(65535)
          .parse(args[0] ?? 3000),
      );
    case "gate":
      return gate(brief.parse(json(file)), args[0]);
    default:
      throw Error(
        "Use plan, start, examples, prefer, avoid, assets, frames, verify, audit or gate. See docs/STUDIO.md.",
      );
  }
}
run(process.argv.slice(2))
  .then((r) => console.log(JSON.stringify(r)))
  .catch((e: unknown) => {
    console.error(
      JSON.stringify({ error: e instanceof Error ? e.message : String(e) }),
    );
    process.exitCode = 1;
  });
