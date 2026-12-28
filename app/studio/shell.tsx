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
  FileText,
  Inbox,
  Layers,
  LayoutDashboard,
  Bell,
  ListChecks,
  Mail,
  Plus,
  Settings,
  Users,
  Workflow,
} from "lucide-react";
import { ToastProvider } from "./toast";
import { DialogProvider } from "./dialog";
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
};
const groups: { label: string; items: Item[] }[] = [
  {
    label: "Work",
    items: [
      { href: "/studio", label: "Dashboard", icon: LayoutDashboard },
      { href: "/studio/leads", label: "Leads", icon: Users, match: ["/studio/leads"] },
      {
        href: "/studio/leads?due=overdue,today&sort=next:asc",
        label: "Follow-ups",
        icon: CalendarClock,
        badge: true,
      },
      { href: "/studio/discover", label: "Discover", icon: Compass },
      { href: "/studio/add", label: "Add leads", icon: Plus },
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
      { href: "/studio/analytics", label: "Analytics", icon: ChartNoAxesCombined },
      { href: "/studio/notifications", label: "Notifications", icon: Bell, unread: true },
      { href: "/studio/settings", label: "Settings", icon: Settings },
    ],
  },
];

function Nav() {
  const path = usePathname();
  const [due, setDue] = useState(0);
  const unread = useUnread();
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
      {groups.map((g) => (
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
      <Link className="library" href="/">
        <ListChecks size={16} aria-hidden="true" />
        Template library ↗
      </Link>
    </nav>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  return (
    <ToastProvider>
      <DialogProvider>
        <div className="studio">
          <aside>
            <Nav />
          </aside>
          <main>{children}</main>
        </div>
      </DialogProvider>
    </ToastProvider>
  );
}
