import { Suspense } from "react";
import { Compliance } from "./compliance";

export const metadata = { title: "Compliance · Client Studio" };
export default function Page() {
  return (
    <Suspense>
      <Compliance />
    </Suspense>
  );
}
