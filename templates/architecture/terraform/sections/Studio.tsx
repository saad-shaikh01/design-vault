import s from "../styles/terraform.module.css";
export default function Studio() {
  return (
    <section id="section-studio" data-section="studio" className={`${s.block} ${s.statement}`}>
      <p className={s.lead}>A principal stays on your project from the first walk to the last snag. We take on few commissions so that sentence can be true.</p>
      <dl>
        <div><dt>We take on</dt><dd>Private villas and residences, and guest houses or small resorts up to forty keys.</dd></div>
        <div><dt>We decline</dt><dd>Show-home fit-outs, speculative towers and sites we have not been allowed to visit.</dd></div>
        <div><dt>Fees</dt><dd>Stated in writing per stage before it starts. The first conversation is free.</dd></div>
      </dl>
    </section>
  );
}
