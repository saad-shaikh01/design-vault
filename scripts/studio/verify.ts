import { randomUUID } from "node:crypto";
import { execFileSync, spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { manifest } from "../../lib/model";
import { json, type Brief } from "./plan";
import { audit } from "./audit";

// Serve only the local production build. Never attach to or stop another server.
export async function verify(b: Brief, port: number) {
  const m = manifest.parse(
    json("templates/" + b.industry + "/" + b.slug + "/template.json"),
  );
  const next = "node_modules/next/dist/bin/next";
  // This loopback server must never use the operator's database or long-lived credentials.
  const password = randomUUID();
  const env = {
    ...process.env,
    STUDIO_PASSWORD: password,
    STUDIO_DIR: "exports/verify-" + randomUUID(),
  };
  function script(name: string, ...args: string[]) {
    execFileSync(
      process.execPath,
      ["--import", "tsx", "scripts/" + name + ".ts", ...args],
      { stdio: "inherit", env },
    );
  }
  script("vault", "validate");
  script("vault", "index");
  execFileSync(process.execPath, [next, "build", "--webpack"], {
    stdio: "inherit",
  });
  const child = spawn(
    process.execPath,
    [next, "start", "-H", "127.0.0.1", "-p", String(port)],
    {
      stdio: ["ignore", "pipe", "inherit"],
      env: { ...env, NO_COLOR: "1" },
    },
  );
  try {
    let output = "";
    child.stdout.on("data", (chunk) => {
      output += chunk.toString();
    });
    let ready = false;
    for (let i = 0; i < 12; i++) {
      if (child.exitCode !== null || child.signalCode)
        throw Error("Production server exited. Check the port.");
      if (output.includes("Ready in")) {
        const r = await fetch("http://127.0.0.1:" + port + "/preview/" + m.id, {
          headers: {
            Authorization:
              "Basic " + Buffer.from("owner:" + password).toString("base64"),
          },
          redirect: "error",
          signal: AbortSignal.timeout(30000),
        });
        if (!r.ok) throw Error("Missing draft " + m.id);
        ready = true;
        break;
      }
      await delay(Math.min(2500, 150 * 2 ** i));
    }
    if (!ready) throw Error("Production server timed out");
    const report = await audit(b, port, password);
    script("tools", "capture", "--id", m.id, "--port", String(port), "--force");
    script("vault", "index");
    return report;
  } finally {
    if (child.exitCode === null) child.kill();
  }
}
