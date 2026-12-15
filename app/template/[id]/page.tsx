import { notFound } from "next/navigation";
import { catalog } from "../../../registry/catalog";
import { Inspector } from "../../ui";
export default async function Detail({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const item = catalog.find((t) => t.id === id);
  if (!item) notFound();
  return <Inspector item={item} items={catalog} />;
}
