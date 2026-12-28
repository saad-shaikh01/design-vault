import { Suspense } from "react";
import { Projects } from "./projects";

export const metadata = { title: "Projects · Client Studio" };
export default function Page() {
  return (
    <Suspense>
      <Projects />
    </Suspense>
  );
}
