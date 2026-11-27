'use client'

import { useState } from "react"
import { DashboardNav } from "./DashboardNav"
import {
  Menu,
  LogOut,
} from "lucide-react"
import { Sheet, SheetContent, SheetTrigger, SheetTitle } from "@/components/ui/sheet"
import { VisuallyHidden } from "@radix-ui/react-visually-hidden"
import { logout } from "@/app/actions/auth-actions"
import { AdminLibrarySwitcher } from "@/components/AdminLibrarySwitcher"

interface MobileNavProps {
  role: string;
  adminLibraries?: { id: string; name: string }[];
  activeLibraryId?: string;
  allowedRoutes?: string[];
}

export function MobileNav({
  role,
  adminLibraries,
  activeLibraryId,
  allowedRoutes,
}: MobileNavProps) {
  const [open, setOpen] = useState(false)


  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger aria-label="Open menu" className="p-2 md:hidden hover:bg-sidebar-accent rounded-lg transition-colors cursor-pointer text-sidebar-foreground">
        <Menu className="w-6 h-6" />
      </SheetTrigger>
      <SheetContent side="left" className="w-64 bg-sidebar text-sidebar-foreground border-sidebar-border p-0 flex flex-col pt-12">
        <VisuallyHidden>
          <SheetTitle>Menu</SheetTitle>
        </VisuallyHidden>
        {role === 'ADMIN' && adminLibraries && activeLibraryId && (
          <div className="px-4 pb-4 border-b border-sidebar-border mb-4">
            <AdminLibrarySwitcher 
              libraries={adminLibraries} 
              activeLibraryId={activeLibraryId} 
            />
          </div>
        )}
        <nav aria-label="Dashboard" className="flex-1 px-3 py-1 overflow-y-auto overflow-x-hidden min-h-0 focusx-sidebar-scroll">
          <DashboardNav allowedRoutes={allowedRoutes ?? []} onNavigate={() => setOpen(false)} />
        </nav>
        
        <div className="p-2.5 border-t border-sidebar-border shrink-0 bg-sidebar/50">
          <form action={logout}>
            <button type="submit" className="w-full text-left px-2.5 py-1.5 rounded-md font-medium text-xs text-destructive hover:bg-destructive/10 transition-colors flex items-center justify-between group">
              <div className="flex items-center gap-2.5">
                <span className="w-4 h-4 flex items-center justify-center shrink-0 [&>svg]:w-4 [&>svg]:h-4"><LogOut className="w-4 h-4" /></span>
                Sign out
              </div>
            </button>
          </form>
        </div>
      </SheetContent>
    </Sheet>
  )
}
