import Method from "../sections/Method";
import Invite from "../sections/Invite";
import Poster from "../components/Poster";
import s from "../site.module.css";
export default function Studio() {
  return (
    <>
      <div className={s.top}>
        <small>East London / since 2018</small>
        <h1>The studio</h1>
        <p>
          We started cutting trailers for a basement club in Dalston. Monday
          mornings meant counting door stamps. We still want to know who showed
          up.
        </p>
      </div>
      <Poster index={1} />
      <div className={s.dark}>
        <h2>In the room</h2>
        {[
          [
            "Jo Ellis",
            "Creative director",
            "Runs the treatments desk and directs our sports films.",
          ],
          [
            "Nia Cole",
            "Strategy lead",
            "Leads field interviews and turns audience research into briefs.",
          ],
          [
            "Ash Bell",
            "Media partner",
            "Designs incrementality tests and negotiates local placements.",
          ],
        ].map(([n, r, d]) => (
          <div className={s.row} key={n}>
            <h3>{n}</h3>
            <div>
              <small>{r}</small>
              <p>{d}</p>
            </div>
          </div>
        ))}
      </div>
      <Method />
      <Invite />
    </>
  );
}
