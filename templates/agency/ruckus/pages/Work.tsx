import Archive from "../sections/Archive";
import Invite from "../sections/Invite";
import s from "../site.module.css";
export default function Work() {
  return (
    <>
      <div className={s.top}>
        <h1>Our work</h1>
        <p>
          From the last mile home to the second room at midnight. Three
          fictional launch stories, with the numbers behind each one.
        </p>
      </div>
      <Archive />
      <Invite />
    </>
  );
}
