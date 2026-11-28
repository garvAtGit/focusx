"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { DASHBOARD_NAV, INBOX_TABS, findNavLocation, matchesRoute } from "./nav-config";

/** Sidebar navigation, grouped into five areas. Shared by desktop and phone. */
export function DashboardNav({
  allowedRoutes,
  onNavigate,
}: {
  allowedRoutes: string[];
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const allowed = new Set(allowedRoutes);

  return (
    <>
      {DASHBOARD_NAV.map((section) => {
        const links = section.links
          .map((link) => {
            const visibleRoutes = link.routes.filter((r) => allowed.has(r));
            return visibleRoutes.length > 0 ? { ...link, href: visibleRoutes[0] } : null;
          })
          .filter((l): l is NonNullable<typeof l> => l !== null);
        if (links.length === 0) return null;

        return (
          <div key={section.label} className="pt-3 first:pt-1">
            <div className="px-2.5 pb-1 text-[12px] font-medium text-sidebar-foreground/50">
              {section.label}
            </div>
            <div className="space-y-0.5">
              {links.map((link) => {
                const isActive = link.routes.some((r) => matchesRoute(pathname, r));
                return (
                  <Link
                    key={link.label}
                    href={link.href}
                    onClick={onNavigate}
                    aria-current={isActive ? "page" : undefined}
                    className={`group flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-[14px] font-medium transition-colors ${
                      isActive
                        ? "bg-primary text-white"
                        : "text-sidebar-foreground/75 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground"
                    }`}
                  >
                    <span
                      className={`flex h-4 w-4 shrink-0 items-center justify-center [&>svg]:h-4 [&>svg]:w-4 ${
                        isActive ? "text-white" : "text-sidebar-foreground/55 group-hover:text-sidebar-foreground"
                      }`}
                    >
                      {link.icon}
                    </span>
                    <span className="truncate">{link.label}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        );
      })}
    </>
  );
}

/** "Money / Financials" for the header. */
export function DashboardBreadcrumb() {
  const pathname = usePathname();
  const location = findNavLocation(pathname);
  if (!location) return null;
  return (
    <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-[14px] text-muted-foreground min-w-0">
      <span className="truncate">{location.section.label}</span>
      <span aria-hidden="true">/</span>
      <span className="truncate font-medium text-foreground">{location.link.label}</span>
    </nav>
  );
}

/** Tabs across Queries, Inquiries and Support tickets so they read as one Inbox. */
export function InboxTabs({ allowedRoutes }: { allowedRoutes: string[] }) {
  const pathname = usePathname();
  const tabs = INBOX_TABS.filter((t) => allowedRoutes.includes(t.href));
  const onInbox = INBOX_TABS.some((t) => matchesRoute(pathname, t.href));
  // Only on the Inbox list pages, not inside a single ticket thread.
  const onListPage = INBOX_TABS.some((t) => pathname === t.href);
  if (!onInbox || !onListPage || tabs.length < 2) return null;

  return (
    <div role="tablist" aria-label="Inbox" className="mb-6 flex w-full gap-1 overflow-x-auto rounded-full bg-slate-50 p-1.5 shadow-inner scrollbar-hide sm:w-fit">
      {tabs.map((tab) => {
        const active = matchesRoute(pathname, tab.href);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            role="tab"
            aria-selected={active}
            className={`shrink-0 rounded-full px-5 py-2.5 text-sm font-semibold whitespace-nowrap transition-all ${
              active
                ? "bg-white text-foreground shadow-sm ring-1 ring-slate-200/50"
                : "text-slate-500 hover:text-slate-800"
            }`}
          >
            {tab.label}
          </Link>
        );
      })}
    </div>
  );
}
