"use client";
import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { FileUp } from "lucide-react";
import { useStudioState, type StudioState } from "../client";
import { ProfileForm } from "../profile-form";
import { PageHead } from "../ui";

export function AddLeads() {
  const router = useRouter();
  const [source, set] = useState("");
  const done = useCallback(
    (op: string, next: StudioState) => {
      window.dispatchEvent(new Event("studio:changed"));
      if (op === "create" && next.id) router.push("/studio/leads/" + next.id);
      else if (op === "import") router.push("/studio/leads");
    },
    [router],
  );
  const { busy, run } = useStudioState(done);
  return (
    <div className="st-page">
      <PageHead
        title="Add leads"
        sub="Import a CSV or add one business with its verified details."
      />
      <fieldset disabled={!!busy}>
        <section>
          <h2>
            <FileUp size={20} aria-hidden="true" /> CSV import
          </h2>
          <p>
            Use a header row and up to 500 records. Duplicate contacts are
            skipped.
          </p>
          <input
            type="file"
            aria-label="CSV file"
            accept=".csv"
            onChange={async (e) => set((await e.target.files?.[0]?.text()) || "")}
          />
          <textarea
            aria-label="CSV data"
            value={source}
            onChange={(e) => set(e.target.value)}
            placeholder={
              'name,industry,city,website,state,phone,email,services\nExample Co,Roofing,Houston,,Unknown,,,"Repairs, Installation"'
            }
          />
          <button onClick={() => void run("import", { csv: source })} disabled={!source}>
            Import CSV
          </button>
        </section>
        <section>
          <h2>New business</h2>
          <ProfileForm run={run} />
        </section>
      </fieldset>
    </div>
  );
}
