"use client";
import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { Apify, Review } from "../integrations";
import { useStudioState, type Result, type Run, type StudioState } from "../client";
import { ProfileForm } from "../profile-form";
import { Field, PageHead, fields } from "../ui";

export function Discover() {
  const router = useRouter();
  const [pick, setPick] = useState<Result>();
  const done = useCallback(
    (op: string, next: StudioState) => {
      window.dispatchEvent(new Event("studio:changed"));
      if (op === "create" && next.id) router.push("/studio/leads/" + next.id);
      else if (op === "apifyImport") router.push("/studio/leads");
    },
    [router],
  );
  const { data, busy, run } = useStudioState(done);
  const action: Run = (op, input) => {
    setPick(undefined);
    return run(op, input);
  };
  return (
    <div className="st-page">
      <PageHead
        title="Discover"
        sub="Find local businesses worth a website draft. Review every match before saving it."
      />
      {!data ? (
        <p>Loading…</p>
      ) : (
        <fieldset disabled={!!busy}>
          <Apify config={data.providers.apify} run={async (o, v) => void (await action(o, v))} />
          <section>
            <h2>Search Google Maps</h2>
            <p>
              Review up to 20 matches. A missing link takes further
              verification.{" "}
              {data.providers.places
                ? ""
                : "Set GOOGLE_PLACES_KEY to enable search."}
            </p>
            <form
              className="split"
              onSubmit={(e) => {
                const v = fields(e);
                setPick(undefined);
                void run("discover", { ...v, missing: !!v.missing });
              }}
            >
              <Field label="Industry" name="industry" required placeholder="Dental clinics" />
              <Field label="City and country" name="city" required placeholder="Houston, USA" />
              <Field name="rating" label="Minimum rating" type="number" value={4} />
              <Field name="reviews" label="Minimum reviews" type="number" value={30} />
              <label className="check">
                <input type="checkbox" name="missing" />
                Without listed website
              </label>
              <button className="primary" disabled={!data.providers.places}>
                Search businesses
              </button>
            </form>
          </section>
          {data.results && (
            <Review
              rows={data.results}
              source={data.source}
              run={async (o, v) => void (await action(o, v))}
              key={JSON.stringify(data.results)}
              review={(i) => setPick(data.results![i])}
            />
          )}
          {pick && (
            <section>
              <h2>Check the business details</h2>
              <p>
                Only retain independently verified information you have rights
                to use.
              </p>
              <ProfileForm key={JSON.stringify(pick)} p={pick} run={run} />
            </section>
          )}
        </fieldset>
      )}
    </div>
  );
}
