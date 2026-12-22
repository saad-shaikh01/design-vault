"use client";
import Link from "next/link";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { GripVertical } from "lucide-react";
import { stages } from "../../../lib/studio/model";
import { Select } from "../select";
import type { Card, Column } from "./board-logic";
export { moveCard } from "./board-logic";

const today = () => new Date().toISOString().slice(0, 10);

type Drag = { card: Card; x: number; y: number; over: string | null };

/**
 * Kanban view. Mouse and touch drag a card by its grip; the Move menu on each card does the
 * same with keyboard or pointer. Escape cancels a drag in progress.
 */
export function Board({
  columns,
  busy,
  onMove,
  onMore,
  canMore,
}: {
  columns: Column[];
  busy: boolean;
  onMove: (card: Card, to: string) => void;
  onMore: () => void;
  canMore: boolean;
}) {
  const [drag, setDrag] = useState<Drag>();
  const scroller = useRef<HTMLDivElement>(null);
  const t = today();

  useEffect(() => {
    if (!drag) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setDrag(undefined);
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [drag]);

  const over = (x: number, y: number) =>
    document
      .elementsFromPoint(x, y)
      .map((el) => (el as HTMLElement).closest?.("[data-stage]") as HTMLElement | null)
      .find(Boolean)?.dataset.stage ?? null;

  const start = (e: PointerEvent<HTMLElement>, card: Card) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ card, x: e.clientX, y: e.clientY, over: null });
  };
  const move = (e: PointerEvent<HTMLElement>) => {
    if (!drag) return;
    const box = scroller.current;
    if (e.clientY > window.innerHeight - 70) window.scrollBy(0, 18);
    else if (e.clientY < 70) window.scrollBy(0, -18);
    if (box) {
      const r = box.getBoundingClientRect();
      if (e.clientX > r.right - 56) box.scrollLeft += 18;
      else if (e.clientX < r.left + 56) box.scrollLeft -= 18;
    }
    setDrag({ ...drag, x: e.clientX, y: e.clientY, over: over(e.clientX, e.clientY) });
  };
  const end = (e: PointerEvent<HTMLElement>, commit: boolean) => {
    if (!drag) return;
    const to = commit ? over(e.clientX, e.clientY) : null;
    const card = drag.card;
    setDrag(undefined);
    if (to && to !== card.stage) onMove(card, to);
  };

  return (
    <div className="bd" data-busy={busy} aria-busy={busy}>
      <div className="bd-scroll" ref={scroller}>
        {columns.map((c) => (
          <section
            key={c.stage}
            className="bd-col"
            data-stage={c.stage}
            data-over={drag?.over === c.stage && drag.card.stage !== c.stage}
            aria-label={`${c.stage}, ${c.total} ${c.total === 1 ? "lead" : "leads"}`}
          >
            <header>
              <h2>{c.stage}</h2>
              <span className="bd-count">{c.total}</span>
            </header>
            <ul>
              {c.items.map((card) => (
                <li
                  key={card.id}
                  className="bd-card"
                  data-dragging={drag?.card.id === card.id}
                >
                  <span
                    className="bd-grip"
                    title="Drag to another stage"
                    aria-hidden="true"
                    onPointerDown={(e) => start(e, card)}
                    onPointerMove={move}
                    onPointerUp={(e) => end(e, true)}
                    onPointerCancel={(e) => end(e, false)}
                  >
                    <GripVertical size={16} />
                  </span>
                  <div className="bd-body">
                    <Link href={`/studio/leads/${card.id}`} className="bd-name">
                      {card.name}
                    </Link>
                    <span className="bd-meta">
                      {[card.industry, card.city].filter(Boolean).join(" · ") || "—"}
                    </span>
                    <span className="bd-row">
                      <span className="bd-score" title="Score">
                        {card.score}
                      </span>
                      {card.next_action_at && (
                        <span
                          className="bd-next"
                          data-late={card.next_action_at <= t}
                          title="Next action"
                        >
                          {card.next_action_at.slice(0, 10)}
                        </span>
                      )}
                      {card.suppressed ? <span className="lv-flag">Suppressed</span> : null}
                    </span>
                    {card.tags && (
                      <span className="bd-tags">
                        {card.tags
                          .split(",")
                          .filter(Boolean)
                          .slice(0, 3)
                          .map((x) => (
                            <i key={x}>{x}</i>
                          ))}
                      </span>
                    )}
                  </div>
                  <Select
                    fixed
                    className="compact bd-move"
                    label={`Move ${card.name} to stage`}
                    summary="Move"
                    options={stages.map((s) => ({ value: s, label: s }))}
                    value={[card.stage]}
                    onChange={([s]) => s !== card.stage && onMove(card, s)}
                  />
                </li>
              ))}
              {c.items.length === 0 && (
                <li className="bd-none">
                  {c.total === 0 ? "No leads" : "Nothing loaded"}
                </li>
              )}
            </ul>
            {c.total > c.items.length && (
              <p className="bd-more">
                Showing {c.items.length} of {c.total}
              </p>
            )}
          </section>
        ))}
      </div>
      {canMore && (
        <button type="button" className="bd-load" onClick={onMore}>
          Show more cards per column
        </button>
      )}
      {drag && (
        <div className="bd-ghost" style={{ left: drag.x, top: drag.y }} aria-hidden="true">
          {drag.card.name}
          {drag.over && drag.over !== drag.card.stage && <small>→ {drag.over}</small>}
        </div>
      )}
    </div>
  );
}
