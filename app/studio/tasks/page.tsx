import { Suspense } from "react";
import { Tasks } from "./tasks";

export const metadata = { title: "Tasks · Client Studio" };
export default function Page() {
  return (
    <Suspense fallback={null}>
      <Tasks />
    </Suspense>
  );
}
