import { Suspense } from "react";
import { Inbox } from "./inbox";

export const metadata = { title: "Inbox · Client Studio" };
export default function Page() {
  return (
    <Suspense fallback={null}>
      <Inbox />
    </Suspense>
  );
}
