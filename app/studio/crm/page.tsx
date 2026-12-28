import { Suspense } from "react";
import { CrmSetup } from "./setup";

export const metadata = { title: "CRM · Client Studio" };
export default function Page() {
  return (
    <Suspense fallback={null}>
      <CrmSetup />
    </Suspense>
  );
}
