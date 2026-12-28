"use client";
import { useEffect, useState } from "react";
import type { FieldDef } from "../../../lib/studio/crm/fields";
import { Select, type Option } from "../select";

/** List filter for custom choice fields. Each option is "fieldId:value" in the `field` URL parameter. */
export function FieldFilter({ value, onChange }: { value: string[]; onChange: (next: string[]) => void }) {
  const [defs, setDefs] = useState<FieldDef[]>([]);
  useEffect(() => {
    let live = true;
    fetch("/api/studio/crm?part=fields", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { fields: [] }))
      .then((d: { fields: FieldDef[] }) => live && setDefs(d.fields))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  const options: Option[] = defs
    .filter((d) => d.kind === "select")
    .flatMap((d) => d.options.map((o) => ({ value: `${d.id}:${o}`, label: `${d.name}: ${o}` })));
  if (!options.length) return null;
  return <Select multiple label="Custom field" summary="Custom field" options={options} value={value} onChange={onChange} />;
}
