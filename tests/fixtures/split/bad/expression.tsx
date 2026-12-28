export default function Page() {
  const on = true as boolean;
  return (
    <>
      <section id="a">a</section>
      {on && <section id="b">b</section>}
    </>
  );
}
