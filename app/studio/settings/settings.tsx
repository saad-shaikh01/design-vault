"use client";
import { UsagePanel } from "../integrations";
import { useStudioState } from "../client";
import { PageHead } from "../ui";
import { MessagingSettings } from "./messaging-settings";
import { ScoringSettings } from "../sourcing/scoring-settings";

export function Settings() {
  const { data } = useStudioState();
  return (
    <div className="st-page">
      <PageHead
        title="Settings"
        sub={`Sender, sending rules, suppression and provider status. Messages go out as ${data?.sender ?? "…"}.`}
      />
      <MessagingSettings />
      <ScoringSettings />
      {data ? (
        <UsagePanel usage={data.usage} providers={data.providers} />
      ) : (
        <p>Loading…</p>
      )}
    </div>
  );
}
