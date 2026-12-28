"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  useEffect,
  useState,
  type ComponentType,
  type ReactNode,
} from "react";
import {
  CalendarClock,
  ChartNoAxesCombined,
  Compass,
  PackageSearch,
  FileText,
  CheckSquare,
  Contact,
  Percent,
  FolderKanban,
  Inbox,
  Layers,
  LayoutDashboard,
  Bell,
  ListChecks,
  Mail,
  Plug,
  Plus,
  Receipt,
  Settings,
  ShieldCheck,
  Smartphone,
  Users,
  Workflow,
} from "lucide-react";
import { ToastProvider } from "./toast";
import { DialogProvider } from "./dialog";
import { PlatformProvider, usePlatform } from "./platform/provider";
import { Preferences } from "./platform/preferences";
import { useUnread } from "./notifications/watcher";

type Item = {
  href: string;
  label: string;
  icon: ComponentType<{ size?: number; "aria-hidden"?: boolean }>;
  /** pathname prefixes that mark the item as current */
  match?: string[];
  badge?: boolean;
  /** shows the unread notification count */
  unread?: boolean;
  soon?: boolean;
  /** roles that see the entry (default: all). The server enforces the same rules. */
  roles?: ("owner" | "sales" | "viewer")[];
};
const groups: { label: string; items: Item[] }[] = [
  {
    label: "Work",
    items: [
      { href: "/studio", label: "Dashboard", icon: LayoutDashboard },
      { href: "/studio/today", label: "Today (phone)", icon: Smartphone },
      { href: "/studio/leads", label: "Leads", icon: Users, match: ["/studio/leads"] },
      {
        href: "/studio/leads?due=overdue,today&sort=next:asc",
        label: "Follow-ups",
        icon: CalendarClock,
        badge: true,
      },
      { href: "/studio/tasks", label: "Tasks", icon: CheckSquare, roles: ["owner", "sales"] },
      { href: "/studio/crm", label: "CRM", icon: Contact, roles: ["owner", "sales"] },
      { href: "/studio/discover", label: "Discover", icon: Compass, roles: ["owner", "sales"] },
      { href: "/studio/sourcing", label: "Sourcing", icon: PackageSearch, roles: ["owner", "sales"] },
      { href: "/studio/add", label: "Add leads", icon: Plus, roles: ["owner", "sales"] },
    ],
  },
  {
    label: "Outreach",
    items: [
      { href: "/studio/outbox", label: "Outbox", icon: Mail },
      { href: "/studio/sequences", label: "Sequences", icon: Workflow },
      { href: "/studio/templates", label: "Templates", icon: FileText },
      { href: "/studio/inbox", label: "Inbox", icon: Inbox },
    ],
  },
  {
    label: "Insights",
    items: [
      { href: "/studio/projects", label: "Projects", icon: FolderKanban, match: ["/studio/projects"], roles: ["owner"] },
      { href: "/studio/billing", label: "Billing", icon: Receipt, match: ["/studio/billing"], roles: ["owner"] },
      { href: "/studio/analytics", label: "Analytics", icon: ChartNoAxesCombined },
      { href: "/studio/sources", label: "Lead sources", icon: Percent, roles: ["owner"] },
      { href: "/studio/notifications", label: "Notifications", icon: Bell, unread: true, roles: ["owner"] },
      { href: "/studio/compliance", label: "Compliance", icon: ShieldCheck, roles: ["owner"] },
      { href: "/studio/settings", label: "Settings", icon: Settings, roles: ["owner"] },
    ],
  },
  {
    label: "Platform",
    items: [
      { href: "/studio/team", label: "Team and audit", icon: ShieldCheck, roles: ["owner"] },
      { href: "/studio/integrations", label: "Integrations", icon: Plug, roles: ["owner"] },
    ],
  },
];

function Nav() {
  const path = usePathname();
  const { me } = usePlatform();
  const role = me?.role ?? "owner";
  const [due, setDue] = useState(0);
  const unread = useUnread(role === "owner");
  // the badge follows the dashboard's follow-up count; pages announce changes with "studio:changed"
  useEffect(() => {
    let live = true;
    const load = () =>
      fetch("/api/studio/dashboard", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => live && d && setDue(d.queue.followUps.total))
        .catch(() => {});
    load();
    window.addEventListener("studio:changed", load);
    return () => {
      live = false;
      window.removeEventListener("studio:changed", load);
    };
  }, []);
  const current = (i: Item) =>
    i.badge
      ? false
      : i.href === "/studio"
        ? path === "/studio"
        : (i.match ?? [i.href]).some((m) => path === m || path.startsWith(m + "/"));
  return (
    <nav aria-label="Studio">
      <Link className="st-brand" href="/">
        <Layers size={24} aria-hidden="true" />
        DesignVault
      </Link>
      {groups.map((g) => ({ ...g, items: g.items.filter((i) => !i.roles || i.roles.includes(role)) })).filter((g) => g.items.length).map((g) => (
        <div className="st-group" key={g.label} role="group" aria-label={g.label}>
          <small>{g.label}</small>
          {g.items.map((i) => (
            <Link
              key={i.href}
              href={i.href}
              aria-current={current(i) ? "page" : undefined}
            >
              <i.icon size={18} aria-hidden={true} />
              {i.label}
              {i.badge && due > 0 && (
                <span className="st-badge" aria-label={`${due} due`}>
                  {due}
                </span>
              )}
              {i.unread && unread > 0 && (
                <span className="st-badge" aria-label={`${unread} unread`}>
                  {unread}
                </span>
              )}
              {i.soon && <em className="st-soon">Soon</em>}
            </Link>
          ))}
        </div>
      ))}
      <Preferences />
      <Link className="library" href="/">
        <ListChecks size={16} aria-hidden="true" />
        Template library ↗
      </Link>
    </nav>
  );
}

const bare = (path: string) => path === "/studio/login" || path.startsWith("/studio/invite/");

function Frame({ children }: { children: ReactNode }) {
  const { me } = usePlatform();
  return (
    <>
      <a className="pl-skip" href="#st-main">
        Skip to content
      </a>
      <aside>
        <Nav />
      </aside>
      <main id="st-main" tabIndex={-1}>
        {me?.role === "viewer" && (
          <p className="pl-viewer" role="status">
            View only: you can read everything your role allows, but changes are switched off.
          </p>
        )}
        {children}
      </main>
    </>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();
  return (
    <ToastProvider>
      <DialogProvider>
        {bare(path) ? (
          <div className="studio pl-bare">
            <main>{children}</main>
          </div>
        ) : (
          <PlatformProvider>
            <Frame>{children}</Frame>
          </PlatformProvider>
        )}
      </DialogProvider>
    </ToastProvider>
  );
}
