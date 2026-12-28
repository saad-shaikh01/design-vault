"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { post } from "../client";
import { useToast } from "../toast";
import { api, changed, Chip, load, type PSummary } from "./common";

/** Small panel for the lead workspace rail: this lead's projects, or a button to start one. */
export function LeadProjects({ leadId }: { leadId: string }) {
  const router = useRouter();
  const toast = useToast();
  const [rows, setRows] = useState<PSummary[]>();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    load<{ projects: PSummary[] }>(`lead=${leadId}`)
      .then((r) => live && setRows(r.projects))
      .catch(() => live && setRows([]));
    return () => {
      live = false;
    };
  }, [leadId]);
  const start = async () => {
    setBusy(true);
    try {
      const r = await post<{ id: string }>(api, { op: "project-create", leadId });
      changed();
      router.push(`/studio/projects/${r.id}`);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not start the project", { tone: "error" });
      setBusy(false);
    }
  };
  return (
    <section className="ws-panel" aria-labelledby="ws-projects">
      <h2 id="ws-projects">Delivery</h2>
      {rows && rows.length > 0 && (
        <ul className="bl-list">
          {rows.map((p) => (
            <li key={p.id}>
              <Link href={`/studio/projects/${p.id}`}>{p.name}</Link>
              <span><Chip value={p.status} /> {p.progress}%</span>
            </li>
          ))}
        </ul>
      )}
      <button type="button" className="bl-link" disabled={busy || !rows} onClick={() => void start()}>
        {rows && rows.length ? "Start another project" : "Start a project"}
      </button>
    </section>
  );
}
