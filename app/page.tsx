import { catalog } from "../registry/catalog";
import { Gallery } from "./gallery";
export default async function Home({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[]>>;
}) {
  const q = await searchParams;
  return (
    <Gallery
      items={catalog}
      initial={Object.fromEntries(
        Object.entries(q).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]),
      )}
    />
  );
}
