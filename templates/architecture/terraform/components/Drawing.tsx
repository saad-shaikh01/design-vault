import type { ReactNode } from "react";
import s from "../styles/terraform.module.css";
// Plan drawn from the scene dimensions in metres. North is up.
export default function Drawing({ children, view = "-15 -10 30 22" }: { children?: ReactNode; view?: string }) {
  return (
    <svg className={s.drawing} viewBox={view} role="img" aria-label="Floor plan of Casa Aloe: pool to the south, one long living floor, hearth wall to the north">
      <g transform="scale(1,-1)">
        <rect x="-14" y="-9" width="28" height="14" className={s.thin} />
        <rect x="-9" y="-6.6" width="13.5" height="3.2" className={s.water} />
        {[0, 1, 2, 3].map((k) => <rect key={k} x="-1.9" y={-6.55 + k * 0.82} width="1.6" height="0.6" className={s.step} />)}
        <path d="M-9 -3.4V5.8H9V-2.4" className={s.wall} />
        <path d="M-8.4 -3.4H-2.4M3.6 -3.4H8.5" className={s.glassline} />
        <path d="M-14 -3.2H-9" className={s.wall} />
        <rect x="-6.9" y="-0.2" width="3.4" height="1.1" className={s.thin} />
        <rect x="-5.8" y="-1.6" width="1.5" height="0.9" className={s.thin} />
        <rect x="1.8" y="-0.9" width="4.2" height="1.2" className={s.thin} />
        <rect x="5" y="5" width="3.4" height="0.5" className={s.solid} />
        <rect x="-4" y="-2" width="11" height="7.5" className={s.over} />
        <circle cx="-12" cy="-0.5" r="1.7" className={s.tree} />
        <circle cx="11.2" cy="-5" r="1.5" className={s.tree} />
        {children}
      </g>
    </svg>
  );
}
