"use client";
import { useState } from "react";
import type { available } from "../../lib/studio/ai";
import type { usage } from "../../lib/studio/usage";
import type { apifyConfig } from "../../lib/studio/apify";
import type { Profile } from "../../lib/studio/model";
import { FormSelect } from "./ui";
import { useAsk } from "./dialog";
export type Providers = {
  engines: ReturnType<typeof available>;
  places: boolean;
  apify: ReturnType<typeof apifyConfig>;
};
export type Usage = ReturnType<typeof usage>;
type Action = (op: string, payload?: Record<string, unknown>) => Promise<void>;
const names = {
  local: "Local template · no API",
  gemini: "Gemini",
  groq: "Groq",
  ollama: "Ollama · local",
  openai: "OpenAI",
  lighthouse: "Local Lighthouse",
  pagespeed: "PageSpeed",
  apify: "Apify",
  places: "Google Places",
};
export function Engine({ providers }: { providers: Providers }) {
  return (
    <FormSelect
      name="engine"
      label="Copy provider"
      value="local"
      items={providers.engines.map((p) => ({
        value: p.id,
        label:
          names[p.id] +
          (!p.enabled ? " · key required" : p.model ? " · " + p.model : ""),
        disabled: !p.enabled,
      }))}
    />
  );
}
export function UsagePanel({
  usage,
  providers,
}: {
  usage: Usage;
  providers: Providers;
}) {
  return (
    <>
      <section>
        <h2>API usage · {usage.month} UTC</h2>
        <p>
          Attempts from this studio include failed calls. Monthly limits apply
          here only. Provider billing and usage on other apps can differ.
        </p>
        <div className="usageList">
          {usage.items.map((item) => {
            const {
              service,
              attempts,
              completed,
              input,
              output,
              cap,
              remaining,
              estimated,
            } = item;
            const engine = providers.engines.find((e) => e.id === service);
            const info =
              service === "apify"
                ? providers.apify.token
                  ? "Token configured"
                  : "Public dataset access"
                : service === "places"
                  ? providers.places
                    ? "Key configured"
                    : "Key required"
                  : engine
                    ? engine.enabled
                      ? engine.model
                      : "Key required"
                    : "Two requests per audit";
            return (
              <article key={service}>
                <div className="line">
                  <b>{names[service]}</b>
                  <span className="tag">
                    {estimated === null
                      ? "Check provider"
                      : new Intl.NumberFormat("en-US", {
                          style: "currency",
                          currency: "USD",
                          maximumFractionDigits: 5,
                        }).format(estimated) + " est."}
                  </span>
                </div>
                <small>{info}</small>
                <p>
                  {attempts} attempts · {completed} completed
                </p>
                {cap !== undefined && (
                  <>
                    <progress value={attempts} max={Math.max(1, cap)} />
                    <small>
                      {Math.max(0, cap - attempts)} of {cap} allowed calls left
                    </small>
                  </>
                )}
                {remaining !== null && (
                  <small>{remaining} included calls left locally</small>
                )}
                {input + output > 0 && (
                  <small>
                    {input} input / {output} output tokens
                  </small>
                )}
              </article>
            );
          })}
        </div>
      </section>
      <section>
        <h2>Control spend</h2>
        <p>
          Set monthly attempt limits and your plan’s pricing in STUDIO_RATES.
          Unpriced calls need a provider check. Review balances and enforce
          account limits with each provider. Apify task costs are separate from
          request counts.
        </p>
        <p>
          Local generation and CSV import work without credentials. For Ollama,
          install the selected model and start the service on this server.
        </p>
      </section>
    </>
  );
}
export function Apify({
  config,
  run,
}: {
  config: Providers["apify"];
  run: Action;
}) {
  const last = config.run;
  const ask = useAsk();
  const [dataset, set] = useState("");
  return (
    <section>
      <h2>Apify</h2>
      <p>
        Read an existing dataset by ID.{" "}
        {config.token
          ? "Token configured for private datasets."
          : "Use a public dataset or set APIFY_TOKEN for private access."}{" "}
        Import only records you have permission to use.
      </p>
      <form
        className="split"
        onSubmit={(e) => {
          e.preventDefault();
          run("apifyRead", Object.fromEntries(new FormData(e.currentTarget)));
        }}
      >
        <label className="full">
          Dataset ID
          <input
            required
            name="dataset"
            placeholder="Dataset ID or owner~name"
            value={dataset}
            onChange={(e) => set(e.target.value)}
          />
        </label>
        <label>
          Start at row offset
          <input
            name="offset"
            type="number"
            min="0"
            defaultValue={0}
            required
          />
        </label>
        <label>
          Rows to review
          <input
            type="number"
            min={1}
            max={100}
            name="limit"
            defaultValue={25}
            required
          />
        </label>
        <label>
          Default industry
          <input name="industry" />
        </label>
        <label>
          Default city
          <input name="city" />
        </label>
        <button className="primary">Review dataset</button>
      </form>
      <details>
        <summary>Run a saved Apify task</summary>
        {config.task && config.token ? (
          <>
            <p>
              Task {config.task} uses the saved input in Apify. Actor and
              platform charges may apply. Review the task and spending limits in
              your account first.
            </p>
            <button
              onClick={() => {
                void ask
                  .confirm({
                    title: "Start the saved Apify task?",
                    body:
                      "Start " +
                      config.task +
                      " on Apify with saved settings? This may incur charges.",
                    confirm: "Start task",
                  })
                  .then((ok) => {
                    if (ok) void run("apifyRun", { confirmed: true });
                  });
              }}
            >
              Start saved task
            </button>
          </>
        ) : (
          <p>
            Set APIFY_TASK_ID and APIFY_TOKEN on the server to enable this
            option. Dataset imports work independently.
          </p>
        )}
      </details>
      {last && (
        <>
          <div className="line">
            <b>Last run · {last.status}</b>
            <button onClick={() => run("apifyStatus")}>Check run</button>
          </div>
          <small>
            {last.id}
            {last.usageTotalUsd != null
              ? " · Apify reports $" + last.usageTotalUsd
              : ""}
          </small>
          {last.defaultDatasetId && last.status === "SUCCEEDED" && (
            <button onClick={() => set(last.defaultDatasetId!)}>
              Use result dataset
            </button>
          )}
        </>
      )}
    </section>
  );
}
export function Review({
  rows,
  source,
  run,
  review,
}: {
  rows: (Profile & { address: string; map: string })[];
  source: string;
  run: Action;
  review: (i: number) => void;
}) {
  const [selected, set] = useState<number[]>([]);
  return (
    <section>
      <h2>
        {source} · {rows.length} matches
      </h2>
      {rows.map((p, i) => (
        <div className="line" key={i}>
          <div>
            {source === "Apify" && (
              <input
                type="checkbox"
                aria-label={"Import " + p.name}
                checked={selected.includes(i)}
                onChange={(e) =>
                  set(
                    e.target.checked
                      ? [...selected, i]
                      : selected.filter((k) => i !== k),
                  )
                }
              />
            )}{" "}
            {p.map ? (
              <a href={p.map} target="_blank" rel="noreferrer">
                {p.name} ↗
              </a>
            ) : (
              <b>{p.name}</b>
            )}
            <p>
              {p.address || p.city} · {p.rating} ★ · {p.reviews} reviews ·{" "}
              {p.state}
            </p>
          </div>
          <button onClick={() => review(i)}>Review</button>
        </div>
      ))}
      {source === "Apify" && selected.length > 0 && (
        <button
          className="primary"
          onClick={() =>
            run("apifyImport", { rows: selected.map((i) => rows[i]) })
          }
        >
          Import {selected.length} verified records
        </button>
      )}
    </section>
  );
}
