import { Suspense } from "react";
import { Sourcing } from "./sourcing";

export const metadata = { title: "Sourcing · Client Studio" };
export default function Page() {
  return (
    <Suspense>
      <Sourcing />
    </Suspense>
  );
}
