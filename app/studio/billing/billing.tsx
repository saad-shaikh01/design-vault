"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { PageHead } from "../ui";
import { Overview } from "./overview";
import { Proposals, Invoices } from "./lists";
import { Packages } from "./packages";
import { BillingSettings } from "./settings";

const tabs = [
  { key: "overview", label: "Overview" },
  { key: "proposals", label: "Proposals" },
  { key: "invoices", label: "Invoices" },
  { key: "packages", label: "Packages" },
  { key: "settings", label: "Settings" },
] as const;

export function Billing() {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const tab = tabs.find((t) => t.key === params.get("tab"))?.key ?? "overview";
  const go = (key: string) => router.replace(`${path}?tab=${key}`, { scroll: false });
  return (
    <div className="st-page bl">
      <PageHead title="Billing" sub="Packages, proposals, invoices and payments. Studio records payments you receive; it never takes card details or moves money." />
      <div className="mg-tabs" role="group" aria-label="Billing sections">
        {tabs.map((t) => (
          <button key={t.key} type="button" aria-pressed={tab === t.key} onClick={() => go(t.key)}>
            {t.label}
          </button>
        ))}
      </div>
      {tab === "overview" && <Overview />}
      {tab === "proposals" && <Proposals params={params} />}
      {tab === "invoices" && <Invoices params={params} />}
      {tab === "packages" && <Packages />}
      {tab === "settings" && <BillingSettings />}
    </div>
  );
}
