import { Suspense } from "react";
import { Outbox } from "./outbox";

export const metadata = { title: "Outbox · Client Studio" };
export default function Page() {
  return (
    <Suspense>
      <Outbox />
    </Suspense>
  );
}
