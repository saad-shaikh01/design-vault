import { Suspense } from "react";
import { ProposalEditor } from "../../proposal-editor";
import "../../billing.css";

export const metadata = { title: "Proposal · Client Studio" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Suspense>
      <ProposalEditor id={id} />
    </Suspense>
  );
}
