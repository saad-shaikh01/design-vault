import { test, expect } from "vitest";
import { moveCard, type Column } from "../app/studio/leads/board-logic";
import { defaultColumns, parseColumns } from "../app/studio/leads/table-columns";

const card = (id: string, stage: string) => ({
  id,
  name: id,
  industry: "",
  city: "",
  stage,
  score: 0,
  tags: "",
  next_action_at: "",
  suppressed: 0,
});
const board = (): Column[] => [
  { stage: "New", total: 30, items: [card("a", "New"), card("b", "New")] },
  { stage: "Qualified", total: 1, items: [card("c", "Qualified")] },
  { stage: "Won", total: 0, items: [] },
];

test("moveCard moves a card and keeps column totals (loaded and unloaded) in step", () => {
  const next = moveCard(board(), "a", "Qualified");
  expect(next[0]).toMatchObject({ total: 29, items: [{ id: "b" }] });
  expect(next[1].total).toBe(2);
  expect(next[1].items.map((i) => i.id)).toEqual(["a", "c"]);
  expect(next[1].items[0].stage).toBe("Qualified");
  expect(board()[0].items).toHaveLength(2); // input is not mutated
});

test("moveCard ignores unknown cards and same-stage drops", () => {
  const b = board();
  expect(moveCard(b, "zzz", "Won")).toBe(b);
  expect(moveCard(b, "a", "New")).toBe(b);
});

test("moving a card back restores the original columns", () => {
  const start = board();
  const back = moveCard(moveCard(start, "b", "Won"), "b", "New");
  expect(back.map((c) => c.total)).toEqual(start.map((c) => c.total));
  expect(back[0].items.map((i) => i.id).sort()).toEqual(["a", "b"]);
});

test("parseColumns keeps known keys in canonical order and falls back to defaults", () => {
  expect(parseColumns(null)).toEqual(defaultColumns);
  expect(parseColumns("not json")).toEqual(defaultColumns);
  expect(parseColumns("[]")).toEqual(defaultColumns);
  expect(parseColumns('["city","bogus","stage"]')).toEqual(["stage", "city"]);
});
