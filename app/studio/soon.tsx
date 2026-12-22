import type { ReactNode } from "react";
import { Empty, PageHead } from "./ui";

/** Designed placeholder for routes whose backend lands in a later phase. */
export function Soon({
  title,
  phase,
  children,
}: {
  title: string;
  phase: string;
  children: ReactNode;
}) {
  return (
    <div className="st-page">
      <PageHead title={title} sub={`Planned for ${phase}`} />
      <Empty title={`${title} is not connected yet`}>{children}</Empty>
    </div>
  );
}
