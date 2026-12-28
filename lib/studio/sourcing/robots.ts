/** Minimal robots.txt reader (RFC 9309 subset): groups, Allow/Disallow with * and $, longest match wins. */
type Rule = { allow: boolean; pattern: string };
export type Robots = { allowed(path: string): boolean };
export const allowAll: Robots = { allowed: () => true };
export const denyAll: Robots = { allowed: () => false };

const toRegex = (p: string) =>
  new RegExp("^" + p.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\\\$$/, "$"));

export function parseRobots(text: string, agent = "designvaultstudio"): Robots {
  const groups: { agents: string[]; rules: Rule[] }[] = [];
  let current: (typeof groups)[number] | undefined;
  let lastWasAgent = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(line);
    if (!m) continue;
    const key = m[1].toLowerCase(),
      value = m[2].trim();
    if (key === "user-agent") {
      if (!current || !lastWasAgent) groups.push((current = { agents: [], rules: [] }));
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
    } else {
      lastWasAgent = false;
      if (current && (key === "allow" || key === "disallow") && value) current.rules.push({ allow: key === "allow", pattern: value });
    }
  }
  const specific = groups.filter((g) => g.agents.some((a) => a !== "*" && agent.includes(a)));
  const chosen = specific.length ? specific : groups.filter((g) => g.agents.includes("*"));
  const rules = chosen.flatMap((g) => g.rules).map((r) => ({ ...r, re: toRegex(r.pattern) }));
  return {
    allowed(path) {
      let best: { allow: boolean; len: number } | undefined;
      for (const r of rules)
        if (r.re.test(path) && (!best || r.pattern.length > best.len || (r.pattern.length === best.len && r.allow)))
          best = { allow: r.allow, len: r.pattern.length };
      return best ? best.allow : true;
    },
  };
}

/** 2xx: parse. 4xx: no robots file, everything allowed. Anything else (5xx, network): treat as disallowed. */
export function robotsFor(status: number, body: string): Robots {
  if (status >= 200 && status < 300) return parseRobots(body);
  if (status >= 400 && status < 500) return allowAll;
  return denyAll;
}
