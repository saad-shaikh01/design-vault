"use client";
import { useState } from "react";
import { states, type Profile } from "../../lib/studio/model";
import type { Run } from "./client";
import { Field, FormSelect, fields } from "./ui";

export function ProfileForm({
  p,
  run,
  editing = false,
}: {
  p?: Partial<Profile>;
  run: Run;
  editing?: boolean;
}) {
  return (
    <form
      className="split"
      onSubmit={(e) => void run(editing ? "profile" : "create", fields(e))}
    >
      <Field name="name" label="Business name" value={p?.name} required />
      <Field name="industry" label="Industry" value={p?.industry} />
      <Field name="city" label="City / Service area" value={p?.city} />
      <Field name="contact" label="Contact person" value={p?.contact} />
      <Field
        name="website"
        type="url"
        label="Website URL"
        value={p?.website}
        placeholder="https://"
      />
      <FormSelect
        name="state"
        label="Website status"
        items={states}
        value={p?.state}
      />
      <Field
        name="email"
        type="email"
        label="Business email"
        value={p?.email}
      />
      <Field name="phone" label="Business phone" value={p?.phone} />
      <Field name="rating" type="number" label="Rating" value={p?.rating} />
      <Field
        name="reviews"
        type="number"
        label="Review count"
        value={p?.reviews}
      />
      <Field
        name="social"
        label="Social profile URL"
        type="url"
        value={p?.social}
      />
      <Field name="hours" label="Opening hours" value={p?.hours} />
      <Field
        name="services"
        type="area"
        label="Services · separate with commas"
        value={p?.services}
      />
      <Field
        name="about"
        label="Verified business description"
        type="area"
        value={p?.about}
      />
      <Field name="source" label="Source" value={p?.source} />
      <input type="hidden" name="placeId" value={p?.placeId || ""} />
      <button className="primary">
        {editing ? "Save profile" : "Add business"}
      </button>
    </form>
  );
}

export function ShareLink({ url }: { url: string }) {
  const [copied, set] = useState(false);
  return (
    <div className="line">
      <a target="_blank" rel="noreferrer" href={url}>
        Open private preview ↗
      </a>
      <button
        type="button"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(url);
            set(true);
          } catch {
            window.prompt("Copy link", url);
          }
        }}
      >
        {copied ? "Copied" : "Copy link"}
      </button>
    </div>
  );
}
