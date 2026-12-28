"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { PageHead } from "../ui";
import { Review } from "./review";
import { Import } from "./import";
import { Searches } from "./searches";
import { Duplicates } from "./duplicates";
import "./sourcing.css";

const tabs = [
  { key: "review", label: "Review queue" },
  { key: "import", label: "Import" },
  { key: "searches", label: "Saved searches" },
  { key: "duplicates", label: "Duplicates" },
] as const;

/** Lead sourcing (P10): everything found or imported waits in the review queue until the owner adds it. */
export function Sourcing() {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const tab = tabs.find((t) => t.key === params.get("tab"))?.key ?? "review";
  const go = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    if (!("page" in patch)) next.delete("page");
    const s = next.toString();
    router.replace(s ? `${path}?${s}` : path, { scroll: false });
  };
  return (
    <div className="st-page sr">
      <PageHead
        title="Sourcing"
        sub="Find, import and review businesses before they become leads. Nothing is added until you approve it."
      />
      <div className="mg-tabs" role="group" aria-label="Sourcing sections">
        {tabs.map((t) => (
          <button key={t.key} type="button" aria-pressed={tab === t.key} onClick={() => go({ tab: t.key === "review" ? "" : t.key, status: "", q: "" })}>
            {t.label}
          </button>
        ))}
      </div>
      {tab === "review" && <Review params={params} go={go} />}
      {tab === "import" && <Import openReview={() => go({ tab: "" })} />}
      {tab === "searches" && <Searches />}
      {tab === "duplicates" && <Duplicates params={params} go={go} />}
    </div>
  );
}
