export default function Services() {
  return (
    <section id="section-services" data-section="services">
      <small>Capabilities / How we work</small>
      <h1>
        From first glance
        <br /> to <em>repeat order.</em>
      </h1>
      {[
        [
          "Art direction",
          "We turn a product brief into a visual territory, a shoot plan and a set of stills and short films for launch.",
        ],
        [
          "Paid media",
          "We test a single creative variable at a time, then move budget toward the audiences that bring in first orders at a sustainable cost.",
        ],
        [
          "Email strategy",
          "We map the gap between a first visit and a second order, then write and build welcome, replenishment and return sequences.",
        ],
      ].map(([title, copy], i) => (
        <details key={title} open={i === 0}>
          <summary>
            0{i + 1} / {title}
          </summary>
          <p>{copy}</p>
        </details>
      ))}
    </section>
  );
}
