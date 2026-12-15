import { asset } from "../../../../lib/model";
import { cases } from "../data";
import s from "../site.module.css";
export default function Poster({ index }: { index: number }) {
  return (
    <div className={s.poster} role="img" aria-label={cases[index].alt}>
      <div
        key={index}
        style={{
          backgroundImage: "url(" + asset("DMA-002", "sheet.png") + ")",
          backgroundPosition: (index === 0 ? 65 : 50) + "% " + index * 50 + "%",
        }}
      />
    </div>
  );
}
