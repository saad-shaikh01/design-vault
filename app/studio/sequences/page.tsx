import { Suspense } from "react";
import { Sequences } from "./sequences";

export const metadata = { title: "Sequences · Client Studio" };
export default function Page() {
  return (
    <Suspense>
      <Sequences />
    </Suspense>
  );
}
