import { Suspense } from "react";
import { LeadsList } from "./list";

export const metadata = { title: "Leads · Client Studio" };
export default function Page() {
  return (
    <Suspense fallback={null}>
      <LeadsList />
    </Suspense>
  );
}
