import { Suspense } from "react";
import { Billing } from "./billing";
import "./billing.css";

export const metadata = { title: "Billing · Client Studio" };
export default function Page() {
  return (
    <Suspense>
      <Billing />
    </Suspense>
  );
}
