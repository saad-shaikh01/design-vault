import s from "../site.module.css";
export default function Questions() {
  return (
    <section id="section-questions" data-section="questions" className={s.band}>
      <h2>Before we start</h2>
      {[
        [
          "Can you work with our in-house team?",
          "Yes. Your team can own production while we shape the brief, run paid tests and hand over the edit plan.",
        ],
        [
          "How soon can we launch?",
          "Allow six weeks for strategy and film production. Media planning runs alongside the shoot. Music licensing and international casting can extend this.",
        ],
        [
          "Who owns the footage?",
          "Your contract specifies final edits, territories and usage windows. We quote raw footage, music extensions and talent renewals separately.",
        ],
      ].map(([q, a]) => (
        <details key={q}>
          <summary>{q}</summary>
          <p>{a}</p>
        </details>
      ))}
    </section>
  );
}
