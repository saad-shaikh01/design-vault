import { Suspense } from "react";
import { Workspace } from "./workspace";

export const metadata = { title: "Lead · Client Studio" };
export default function Page() {
  return (
    <Suspense fallback={null}>
      <Workspace />
    </Suspense>
  );
}
