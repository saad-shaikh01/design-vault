import { cases, pathFor } from "../data";
import Poster from "./Poster";
import s from "../site.module.css";
export default function Case({ index }: { index: number }) {
  const c = cases[index],
    next = (index + 1) % cases.length;
  return (
    <>
      <div className={s.top}>
        <small>
          Case 0{index + 1} / {c.tag}
        </small>
        <h1>{c.name}</h1>
      </div>
      <Poster index={index} />
      <div className={s.split}>
        <small>The assignment</small>
        <div>
          <h2>{c.line}</h2>
          <p>{c.goal}</p>
        </div>
      </div>
      <div className={s.dark}>
        <div className={s.pair}>
          <div>
            <h3>On set</h3>
            <p>{c.idea}</p>
          </div>
          <div>
            <h3>In market</h3>
            <p>{c.media}</p>
          </div>
        </div>
      </div>
      <div className={s.hot}>
        <small>Illustrative result / fictional campaign</small>
        <strong>{c.stat}</strong>
        <p>{c.proof}</p>
      </div>
      <div className={s.band}>
        <small>Next campaign</small>
        <a className={s.big} href={pathFor(next)}>
          {cases[next].name}{" "}
          <svg
            width="0.78em"
            height="0.78em"
            aria-hidden="true"
            viewBox="0 0 20 20"
          >
            <path
              d="M2 18 18 2M2 2h16v16"
              fill="none"
              stroke="currentColor"
              strokeWidth="3"
            />
          </svg>
        </a>
      </div>
    </>
  );
}
