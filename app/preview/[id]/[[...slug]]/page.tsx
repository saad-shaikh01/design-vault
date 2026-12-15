import { variables } from "../../../../lib/model";
import { notFound } from "next/navigation";
import { modules } from "../../../../registry/imports";
import { catalog } from "../../../../registry/catalog";
import type { ComponentType, ReactNode } from "react";
export default async function Preview({
  params,
}: {
  params: Promise<{ id: string; slug?: string[] }>;
}) {
  const { id, slug = [] } = await params;
  const m = catalog.find((t) => t.id === id);
  const page = m?.pages.find((p) => p.path === "/" + slug.join("/"));
  if (!m || !page) notFound();
  const loaders: Record<
    string,
    () => Promise<{ default: ComponentType<{ children: ReactNode }> }>
  > = modules;
  const [{ default: Layout }, { default: Page }] = await Promise.all([
    loaders[m.folder + "/" + m.layoutFile](),
    loaders[m.folder + "/" + page.file](),
  ]);
  return (
    <div style={variables(m.tokens)}>
      <Layout>
        <Page>{null}</Page>
      </Layout>
    </div>
  );
}
