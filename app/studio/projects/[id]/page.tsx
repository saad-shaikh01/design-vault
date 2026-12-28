import { Suspense } from "react";
import { ProjectView } from "../project-view";

export const metadata = { title: "Project · Client Studio" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Suspense>
      <ProjectView id={id} />
    </Suspense>
  );
}
