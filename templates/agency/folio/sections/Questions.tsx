import s from "../site.module.css";
export default function Questions() {
  return (
    <section
      id="section-questions"
      data-section="questions"
      className={s.split}
    >
      <div>
        <small>06 / FAQ</small>
        <h2>
          Before we <em>start.</em>
        </h2>
      </div>
      <div>
        {[
          [
            "Can we start with a single project?",
            "Yes. A product shoot, a launch or a welcome email sequence can each have its own brief, budget and handover.",
          ],
          [
            "Do we need an in-house team?",
            "We need one person who can approve creative work and share commercial priorities. We can work alongside your designers or handle production.",
          ],
          [
            "How do you report results?",
            "Every Friday we share spend, orders and the decisions we recommend. We flag stock changes and promotions that may have affected the numbers.",
          ],
          [
            "Who owns the ad accounts?",
            "Your team keeps ownership. We work through partner access and hand over campaign files and reporting notes at the end.",
          ],
        ].map(([q, a]) => (
          <details key={q}>
            <summary>{q}</summary>
            <p>{a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
