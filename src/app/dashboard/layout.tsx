import { DashboardNav, DashboardBreadcrumb, InboxTabs } from "./DashboardNav";
import Link from "next/link";
import Image from "next/image";
import { ReactNode } from "react";
import { redirect } from "next/navigation";
import { MobileNav } from "./MobileNav";
import { logout, getSession } from "@/app/actions/auth-actions";
import { Suspense } from "react";
import { CommandPalette } from "@/components/command/CommandPalette";
import {
  Search,
  LogOut,
  Lock,
} from "lucide-react";
import prisma from "@/lib/prisma";
import { getActiveLibrary } from "@/lib/dashboard-utils";
import { getEffectiveStaffPermissions } from "@/lib/permissions";
import { AdminLibrarySwitcher } from "@/components/AdminLibrarySwitcher";
import { NotificationBell } from "@/components/NotificationBell";
import { NotificationProvider } from "@/components/notifications/NotificationProvider";

async function DashboardAuthWrapper({ children }: { children: ReactNode }) {
  const session = await getSession();
  if (!session) redirect("/login");

  const activeLib = await getActiveLibrary(session);

  let adminLibraries: { id: string; name: string }[] = [];
  let activeLibraryId = "";
  if (session.role === 'ADMIN') {
    if (activeLib) activeLibraryId = activeLib.id;
    adminLibraries = await prisma.library.findMany({
      select: { id: true, name: true },
      orderBy: { createdAt: 'asc' },
    });
  }

  // Resolve user's effective permissions for active library
  const resolution = activeLib
    ? await getEffectiveStaffPermissions(session.userId, activeLib.id)
    : null;

  // Authorization gate: must be ADMIN, LIBRARIAN, or ACTIVE staff member
  const isAuthorizedStaff =
    session.role === 'ADMIN' ||
    session.role === 'LIBRARIAN' ||
    (resolution && resolution.status === 'ACTIVE');

  if (!isAuthorizedStaff) {
    redirect("/");
  }

  // Compute allowed navigation routes
  const allowedRoutes: string[] = [];
  if (session.role === 'ADMIN' || session.role === 'LIBRARIAN' || resolution?.isAdmin || resolution?.isOwner) {
      allowedRoutes.push(
        '/dashboard',
        '/dashboard/students',
        '/dashboard/history',
        '/dashboard/notifications',
        '/dashboard/queries',
        '/dashboard/inquiries',
        '/dashboard/financials',
        '/dashboard/seats',
        '/dashboard/plans',
        '/dashboard/approvals',
        '/dashboard/scanner',
        '/dashboard/check-in-code',
        '/dashboard/hardware',
        '/dashboard/tickets',
        '/dashboard/staff',
        '/dashboard/widgets',
        '/dashboard/settings',
        '/dashboard/rules'
      );
    } else if (resolution && resolution.status === 'ACTIVE') {
      allowedRoutes.push('/dashboard/tickets');
      if (resolution.permissions.length > 0) allowedRoutes.push('/dashboard', '/dashboard/history');
      if (resolution.permissions.includes('students.view')) allowedRoutes.push('/dashboard/students');
      if (resolution.permissions.includes('notifications.view')) allowedRoutes.push('/dashboard/notifications');
      if (resolution.permissions.includes('queries.view')) allowedRoutes.push('/dashboard/queries');
      if (resolution.permissions.includes('inquiries.view')) allowedRoutes.push('/dashboard/inquiries');
      if (resolution.permissions.includes('financials.view')) allowedRoutes.push('/dashboard/financials');
      if (resolution.permissions.includes('seats.view')) allowedRoutes.push('/dashboard/seats');
      if (resolution.permissions.includes('plans.view')) allowedRoutes.push('/dashboard/plans');
      if (resolution.permissions.includes('approvals.view')) allowedRoutes.push('/dashboard/approvals');
      if (
        resolution.permissions.includes('attendance.view') ||
        resolution.permissions.includes('attendance.manage')
      ) {
        allowedRoutes.push('/dashboard/scanner', '/dashboard/check-in-code');
      }
      if (resolution.permissions.includes('hardware.view')) allowedRoutes.push('/dashboard/hardware');
      if (resolution.permissions.includes('staff.view')) allowedRoutes.push('/dashboard/staff');
      if (resolution.permissions.includes('widgets.view')) allowedRoutes.push('/dashboard/widgets');
      if (resolution.permissions.includes('settings.view')) allowedRoutes.push('/dashboard/settings');
      if (resolution.permissions.includes('rules.view')) allowedRoutes.push('/dashboard/rules');
  } else if (session.role === 'RECEPTIONIST') {
    // Safe fallback for legacy receptionists
    allowedRoutes.push('/dashboard', '/dashboard/students', '/dashboard/history', '/dashboard/notifications', '/dashboard/queries', '/dashboard/inquiries', '/dashboard/tickets', '/dashboard/approvals', '/dashboard/scanner', '/dashboard/check-in-code');
  }

  const isVisible = (href: string) => allowedRoutes.includes(href);

  const librarianNotifications = await prisma.notification.findMany({
    where: {
      OR: [{ userId: session.userId }, { studentId: session.userId }],
    },
    orderBy: { createdAt: 'desc' },
    take: 20,
  });

  const displayRole = resolution?.isOwner
    ? 'OWNER'
    : resolution?.role !== 'NONE'
    ? resolution?.role
    : session.role;

  return (
    <NotificationProvider userId={session.userId} initialNotifications={librarianNotifications}>
      <div className="flex min-h-screen bg-background">
        {/* Sidebar */}
        <aside className="w-64 bg-sidebar text-sidebar-foreground flex flex-col shadow-lg border-r border-sidebar-border hidden md:flex h-screen sticky top-0 shrink-0 select-none">
          <div className="px-4 pt-3.5 pb-2 shrink-0">
            <Link href="/dashboard" className="flex items-center gap-2 group">
              <Image src="/final-logo.svg" alt="FocusX Logo" width={34} height={34} className="object-contain shrink-0" />
              <span className="text-lg font-heading font-semibold text-sidebar-foreground tracking-tight">FocusX</span>
            </Link>
            <div className="mt-2.5 flex items-center justify-between px-2.5 py-1.5 bg-background hover:bg-muted border border-border/80 rounded-md text-xs text-muted-foreground shadow-2xs transition-colors cursor-pointer">
              <div className="flex items-center gap-2">
                <Search className="w-3.5 h-3.5 opacity-70" />
                <span className="text-[13px] text-muted-foreground">Search…</span>
              </div>
              <kbd className="font-sans text-xs bg-muted text-slate-600 px-1.5 py-0.5 rounded border border-border/60 font-mono">⌘K</kbd>
            </div>
            {session.role !== 'ADMIN' && activeLib && (
              <div className="mt-3 flex items-center gap-2.5 rounded-md px-1 py-1">
                {activeLib.photos?.[0] ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={activeLib.photos[0]} alt="" className="h-8 w-8 shrink-0 rounded-full object-cover ring-1 ring-sidebar-border" />
                ) : (
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-sidebar-accent text-[13px] font-semibold text-sidebar-foreground">
                    {activeLib.name.charAt(0)}
                  </span>
                )}
                <span className="truncate text-[14px] font-medium text-sidebar-foreground">{activeLib.name}</span>
              </div>
            )}
            {session.role === 'ADMIN' && (
              <div className="space-y-1.5 mt-2">
                <AdminLibrarySwitcher 
                  libraries={adminLibraries} 
                  activeLibraryId={activeLibraryId} 
                />
                <Link
                  href="/admin"
                  className="flex items-center justify-between px-2.5 py-1.5 rounded-md text-sidebar-foreground/70 hover:text-sidebar-foreground hover:bg-sidebar-accent border border-sidebar-border text-[13px] font-medium transition-colors"
                >
                  <span>Admin console</span>
                  <span aria-hidden="true">&rarr;</span>
                </Link>
              </div>
            )}
          </div>
          
          <nav aria-label="Dashboard" className="flex-1 px-3 py-1 overflow-y-auto overflow-x-hidden min-h-0 focusx-sidebar-scroll">
            <DashboardNav allowedRoutes={allowedRoutes} />
          </nav>

          <div className="p-2.5 border-t border-sidebar-border shrink-0 bg-sidebar/50">
            <form action={logout}>
              <button 
                type="submit" 
                className="w-full text-left px-2.5 py-1.5 rounded-md font-medium text-xs text-destructive hover:bg-destructive/10 transition-colors flex items-center justify-between group"
              >
                <div className="flex items-center gap-2.5">
                  <span className="w-4 h-4 flex items-center justify-center shrink-0 [&>svg]:w-4 [&>svg]:h-4">
                    <LogOut className="w-4 h-4" />
                  </span>
                  <span>Sign out</span>
                </div>
              </button>
            </form>
          </div>
        </aside>

        {/* Main Content Area */}
        <main id="main-content" tabIndex={-1} className="flex-1 flex flex-col overflow-hidden max-h-screen outline-none">
          {/* Desktop Top Header Bar with Live Bell */}
          <header className="hidden md:flex h-14 border-b border-sidebar-border bg-card/60 backdrop-blur-md items-center justify-between px-8 sticky top-0 z-30 shrink-0">
            <div className="flex items-center gap-2">
              <span className="text-[14px] font-medium text-foreground truncate max-w-[32ch]">
                {activeLib?.name || 'Dashboard'}
              </span>
              <span aria-hidden="true" className="text-border">|</span>
              <DashboardBreadcrumb />
            </div>
            <div className="flex items-center gap-3">
              <NotificationBell />
              <span className="text-[12px] px-2.5 py-1 bg-muted text-foreground rounded-full font-medium">
                {String(displayRole ?? '').toLowerCase().replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase())}
              </span>
            </div>
          </header>

          {/* Mobile Header */}
          <header className="md:hidden flex items-center justify-between p-4 bg-sidebar text-sidebar-foreground border-b border-sidebar-border">
            <Link href="/dashboard" className="flex items-center gap-2 group">
              <Image src="/final-logo.svg" alt="FocusX Logo" width={48} height={48} className="object-contain" />
              <span className="text-xl font-heading font-semibold text-sidebar-primary hidden sm:block">FocusX</span>
            </Link>
            <div className="flex items-center gap-2">
              <NotificationBell />
              <MobileNav
                role={session.role}
                adminLibraries={adminLibraries}
                activeLibraryId={activeLibraryId}
                allowedRoutes={allowedRoutes}
              />
            </div>
          </header>
          
          <div className="flex-1 overflow-y-auto p-6 md:p-8 bg-background">
            {allowedRoutes.length === 0 ? (
              <div className="max-w-md mx-auto my-12 p-8 border border-border bg-card rounded-2xl shadow-sm text-center">
                <div className="w-12 h-12 bg-muted text-muted-foreground rounded-full flex items-center justify-center mx-auto mb-4">
                  <Lock className="w-6 h-6" />
                </div>
                <h2 className="text-xl font-semibold font-heading text-foreground mb-2">Restricted Access</h2>
                <p className="text-sm text-muted-foreground mb-4">
                  Your staff account does not currently have permissions to view any dashboard modules. Please contact your library owner to request access.
                </p>
                <form action={logout}>
                  <button
                    type="submit"
                    className="px-4 py-2 bg-muted hover:bg-muted/80 text-foreground font-medium rounded-lg text-sm transition-colors"
                  >
                    Logout
                  </button>
                </form>
              </div>
            ) : (
              <>
                <InboxTabs allowedRoutes={allowedRoutes} />
                {children}
              </>
            )}
          </div>
        </main>
        
        <CommandPalette />
      </div>
    </NotificationProvider>
  );
}

export default function LibrarianLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="animate-pulse flex flex-col items-center">
          <div className="w-12 h-12 rounded-full border-4 border-primary border-t-transparent animate-spin mb-4" />
          <p className="text-muted-foreground font-medium">Loading Dashboard...</p>
        </div>
      </div>
    }>
      <DashboardAuthWrapper>{children}</DashboardAuthWrapper>
    </Suspense>
  );
}
