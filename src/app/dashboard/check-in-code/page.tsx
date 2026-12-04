import { getSession } from "@/app/actions/auth-actions";
import { getActiveLibrary } from "@/lib/dashboard-utils";
import { redirect } from "next/navigation";
import { hasPermission } from "@/lib/permissions";
import { CheckInCodeClient } from "./CheckInCodeClient";

export const metadata = {
  title: "Check-in code - FocusX Dashboard",
};

export default async function CheckInCodePage() {
  const session = await getSession();
  if (!session) redirect("/login");

  const activeLibrary = await getActiveLibrary(session);
  if (!activeLibrary) {
    return (
      <div className="flex items-center justify-center h-full">
        <p className="text-muted-foreground">No active library found. Please select a library first.</p>
      </div>
    );
  }

  const canView =
    (await hasPermission(session, activeLibrary.id, "attendance.view")) ||
    (await hasPermission(session, activeLibrary.id, "attendance.manage"));
  if (!canView) redirect("/dashboard");

  return <CheckInCodeClient />;
}
