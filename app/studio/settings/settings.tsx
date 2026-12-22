"use client";
import { UsagePanel } from "../integrations";
import { useStudioState } from "../client";
import { PageHead } from "../ui";

export function Settings() {
  const { data } = useStudioState();
  return (
    <div className="st-page">
      <PageHead
        title="Settings"
        sub={`Provider status and API usage. Messages go out as ${data?.sender ?? "…"}.`}
      />
      {data ? (
        <>
          <UsagePanel usage={data.usage} providers={data.providers} />
          <section>
            <h2>Sending and compliance</h2>
            <p>
              Sender identity, postal address, daily caps, send windows, the
              suppression list and backups arrive with the messaging phases.
              Until then outreach is prepared here and sent by hand.
            </p>
          </section>
        </>
      ) : (
        <p>Loading…</p>
      )}
    </div>
  );
}
