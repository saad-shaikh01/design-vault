import Print from "../components/Print";
export default function Studio() {
  return (
    <section id="section-studio" data-section="studio">
      <h1>The studio</h1>
      <p>
        We design record sleeves, posters and books in East London. Every
        project starts with a paper proof and a conversation about ink.
      </p>
      <Print variant={1} />
    </section>
  );
}
