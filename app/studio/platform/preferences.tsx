"use client";
import { Command, Download, Keyboard, LogOut } from "lucide-react";
import { usePlatform, type Prefs } from "./provider";

function Segment<K extends keyof Prefs>({ label, name, options }: { label: string; name: K; options: { value: Prefs[K]; label: string }[] }) {
  const { prefs, setPrefs } = usePlatform();
  return (
    <div className="pl-seg" role="group" aria-label={label}>
      <span>{label}</span>
      <div>
        {options.map((o) => (
          <button key={o.value} type="button" aria-pressed={prefs[name] === o.value} onClick={() => setPrefs({ [name]: o.value } as Partial<Prefs>)}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Sidebar block: who is signed in, theme, table density, command palette, install and sign out. */
export function Preferences() {
  const { me, install, signOut, openPalette, openHelp } = usePlatform();
  return (
    <section className="pl-prefs" aria-label="Your preferences">
      {me && (
        <p className="pl-who">
          <strong>{me.name}</strong>
          <span>{me.roleLabel}</span>
        </p>
      )}
      <Segment label="Theme" name="theme" options={[{ value: "light", label: "Light" }, { value: "dark", label: "Dark" }, { value: "system", label: "Auto" }]} />
      <Segment label="Table density" name="density" options={[{ value: "comfortable", label: "Roomy" }, { value: "compact", label: "Compact" }]} />
      <div className="pl-tools">
        <button type="button" onClick={openPalette} aria-label="Open command palette (Control or Command K)">
          <Command size={15} aria-hidden="true" /> Commands <kbd>⌘K</kbd>
        </button>
        <button type="button" onClick={openHelp}>
          <Keyboard size={15} aria-hidden="true" /> Shortcuts <kbd>?</kbd>
        </button>
        {install && (
          <button type="button" onClick={() => void install()}>
            <Download size={15} aria-hidden="true" /> Install app
          </button>
        )}
        {me?.via === "session" && (
          <button type="button" onClick={() => void signOut()}>
            <LogOut size={15} aria-hidden="true" /> Sign out
          </button>
        )}
      </div>
    </section>
  );
}
