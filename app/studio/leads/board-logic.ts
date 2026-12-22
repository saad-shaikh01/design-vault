export type Card = {
  id: string;
  name: string;
  industry: string;
  city: string;
  stage: string;
  score: number;
  tags: string;
  next_action_at: string;
  suppressed: number;
};
export type Column = { stage: string; total: number; items: Card[] };

/** Returns the columns after moving one card; totals follow the card. Pure so it can be tested. */
export function moveCard(columns: Column[], id: string, to: string): Column[] {
  const from = columns.find((c) => c.items.some((i) => i.id === id));
  const card = from?.items.find((i) => i.id === id);
  if (!from || !card || from.stage === to) return columns;
  return columns.map((c) =>
    c.stage === from.stage
      ? { ...c, total: c.total - 1, items: c.items.filter((i) => i.id !== id) }
      : c.stage === to
        ? { ...c, total: c.total + 1, items: [{ ...card, stage: to }, ...c.items] }
        : c,
  );
}

