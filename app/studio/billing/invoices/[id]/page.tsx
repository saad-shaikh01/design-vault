import { Suspense } from "react";
import { InvoiceView } from "../../invoice-view";
import "../../billing.css";

export const metadata = { title: "Invoice · Client Studio" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Suspense>
      <InvoiceView id={id} />
    </Suspense>
  );
}
