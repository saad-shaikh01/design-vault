import { describe, expect, it } from "vitest";
import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildTotals, billable, compare, renderReport } from "../scripts/usage-report";

const SECRET = "SECRET-MESSAGE-TEXT user@example.com";
const asst = (id: string, usage: object, content: object[] = []) =>
  JSON.stringify({ type: "assistant", message: { id, content, usage } });
const toolUse = (id: string, name: string) => ({ type: "tool_use", id, name, input: { file_path: SECRET } });
const result = (id: string, content: unknown) =>
  JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content }] } });

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "usage-"));
  mkdirSync(join(dir, "sub"));
  writeFileSync(
    join(dir, "a.jsonl"),
    [
      asst("m1", { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 100, cache_creation_input_tokens: 20 }, [toolUse("t1", "Read")]),
      asst("m1", { input_tokens: 10, output_tokens: 50, cache_read_input_tokens: 100, cache_creation_input_tokens: 20 }),
      result("t1", "x".repeat(400) + SECRET),
      asst("m2", { input_tokens: 1, output_tokens: 2 }, [toolUse("t2", "shot")]),
      result("t2", [{ type: "image", source: {} }, { type: "text", text: "y".repeat(40) }]),
      "not json {{",
    ].join("\n"),
  );
  writeFileSync(join(dir, "sub", "b.jsonl"), asst("m3", { input_tokens: 4, output_tokens: 4 }));
  writeFileSync(join(dir, "ignore.txt"), "nope");
  return dir;
}

describe("usage report", () => {
  it("sums categories, dedupes streamed messages, attributes tool results", () => {
    const t = buildTotals([fixture()]);
    expect(t.sessions).toBe(2);
    expect(t.assistantMessages).toBe(3);
    expect(t.input).toBe(15);
    expect(t.output).toBe(56);
    expect(t.cacheRead).toBe(100);
    expect(t.cacheCreation).toBe(20);
    expect(t.images).toBe(1);
    expect(t.toolResults.Read.calls).toBe(1);
    expect(t.toolResults.Read.estTokens).toBe(Math.ceil((400 + SECRET.length) / 4));
    expect(t.toolResults.shot.estTokens).toBe(10);
  });

  it("never emits message text or emails", () => {
    const out = renderReport(buildTotals([fixture()]), "fx");
    expect(out).not.toContain("SECRET");
    expect(out).not.toContain("@");
    expect(out).toContain("Counts only");
  });

  it("compares honestly against the quarter target", () => {
    const mk = (output: number) => ({ ...buildTotals([]), output });
    expect(compare(mk(1000), mk(200))).toContain("meets the target");
    expect(compare(mk(1000), mk(300))).toContain("does NOT meet");
    expect(compare(mk(0), mk(5))).toContain("no baseline");
    expect(billable(mk(7))).toBe(7);
  });
});
