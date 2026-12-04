import type { ReactNode } from "react";
import {
  LayoutDashboard,
  Users,
  Inbox,
  Wallet,
  Grid,
  List,
  ShieldCheck,
  UserCheck,
  AppWindow,
  Settings,
  Zap,
  ScanLine,
  Cpu,
  Bell,
  History,
  KeyRound,
} from "lucide-react";

export type DashboardNavLink = {
  label: string;
  /** Where the link goes. For grouped links (Inbox) the first allowed route is used. */
  href: string;
  /** Every route this link stands for. Visible if any is allowed; active on any. */
  routes: string[];
  icon: ReactNode;
};

export type DashboardNavSection = {
  label: string;
  links: DashboardNavLink[];
};

/** The three message pages shown together as one Inbox, in tab order. */
export const INBOX_TABS = [
  { href: "/dashboard/queries", label: "Queries & feedback" },
  { href: "/dashboard/inquiries", label: "Inquiries & leads" },
  { href: "/dashboard/tickets", label: "Support tickets" },
] as const;

/**
 * Owner navigation grouped by the owner's day, not by database table.
 * Every route is unchanged; only grouping and labels differ.
 */
export const DASHBOARD_NAV: DashboardNavSection[] = [
  {
    label: "Today",
    links: [
      { label: "Overview", href: "/dashboard", routes: ["/dashboard"], icon: <LayoutDashboard /> },
      { label: "Approvals", href: "/dashboard/approvals", routes: ["/dashboard/approvals"], icon: <ShieldCheck /> },
      { label: "Activity", href: "/dashboard/history", routes: ["/dashboard/history"], icon: <History /> },
    ],
  },
  {
    label: "Members",
    links: [
      { label: "Students", href: "/dashboard/students", routes: ["/dashboard/students"], icon: <Users /> },
      { label: "Inbox", href: "/dashboard/queries", routes: INBOX_TABS.map((t) => t.href), icon: <Inbox /> },
      { label: "Notifications", href: "/dashboard/notifications", routes: ["/dashboard/notifications"], icon: <Bell /> },
    ],
  },
  {
    label: "Money",
    links: [
      { label: "Financials", href: "/dashboard/financials", routes: ["/dashboard/financials"], icon: <Wallet /> },
      { label: "Plans & prices", href: "/dashboard/plans", routes: ["/dashboard/plans"], icon: <List /> },
    ],
  },
  {
    label: "Space",
    links: [
      { label: "Seats & lockers", href: "/dashboard/seats", routes: ["/dashboard/seats"], icon: <Grid /> },
      { label: "Check-in code", href: "/dashboard/check-in-code", routes: ["/dashboard/check-in-code"], icon: <KeyRound /> },
      { label: "Web scanner", href: "/dashboard/scanner", routes: ["/dashboard/scanner"], icon: <ScanLine /> },
      { label: "Hardware", href: "/dashboard/hardware", routes: ["/dashboard/hardware"], icon: <Cpu /> },
      { label: "Automations", href: "/dashboard/rules", routes: ["/dashboard/rules"], icon: <Zap /> },
      { label: "Widgets", href: "/dashboard/widgets", routes: ["/dashboard/widgets"], icon: <AppWindow /> },
    ],
  },
  {
    label: "Team & settings",
    links: [
      { label: "Staff & roles", href: "/dashboard/staff", routes: ["/dashboard/staff"], icon: <UserCheck /> },
      { label: "Settings", href: "/dashboard/settings", routes: ["/dashboard/settings"], icon: <Settings /> },
    ],
  },
];

/** True if `pathname` is `route` or below it ("/dashboard" only matches itself). */
export function matchesRoute(pathname: string, route: string): boolean {
  if (route === "/dashboard") return pathname === "/dashboard";
  return pathname === route || pathname.startsWith(route + "/");
}

/** Section and link for the current page, for the header breadcrumb. */
export function findNavLocation(pathname: string) {
  for (const section of DASHBOARD_NAV) {
    for (const link of section.links) {
      if (link.routes.some((r) => matchesRoute(pathname, r))) return { section, link };
    }
  }
  return null;
}
