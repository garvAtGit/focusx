"use client";

import React, { useState, useEffect, useRef, useMemo } from "react";
import Link from "next/link";
import { NeedsAttention } from "./NeedsAttention";
import { CountUp } from "@/components/ui/count-up";
import LiveSeatMap from "@/components/LiveSeatMap";
import { 
  UserCheck, LayoutGrid, Timer, BellRing, 
  TrendingUp, ArrowUpRight, ArrowDownRight, ArrowRight,
  MoreHorizontal, ChevronDown, CheckCircle2, CheckSquare, Settings, Settings2, FileText, 
  MapPin, LogIn, LogOut, CreditCard, Wallet, BookOpen, UserPlus, XCircle, Users
} from "lucide-react";
import { 
  AreaChart, Area, XAxis, YAxis, CartesianGrid, 
  Tooltip, ResponsiveContainer 
} from 'recharts';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { useRouter } from "next/navigation";
import { createClient } from "@supabase/supabase-js";
import { StudentProfileModal } from "@/components/StudentProfileModal";
import { AssignRFIDModal } from "@/components/AssignRFIDModal";
import { auth } from "@/lib/firebase/clientApp";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
const supabase = createClient(supabaseUrl, supabaseKey);

export function DashboardOverviewClient({
  library,
  seatLayout = [],
  bookedSeatIds = [],
  studentCount,
  occupancyPercentage,
  bookedSeats,
  totalSeats,
  expiringCount,
  pendingQueries,
  studentsInside,
  chartData,
  todaysAttendance,
  pendingApprovals,
  liveAccess,
  recentActivity = [],
  todaysTransactions,
  relays = [],
  logs = []
}: any) {
  const [expandedStudent, setExpandedStudent] = useState<string | null>(todaysAttendance[0]?.name || null);
  const [profileStudentId, setProfileStudentId] = useState<string | null>(null);
  const [rfidTagToAssign, setRfidTagToAssign] = useState<string | null>(null);
  const [activeChartData, setActiveChartData] = useState(chartData);
  const [dateRange, setDateRange] = useState("30d");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");
  const [isLoadingChart, setIsLoadingChart] = useState(false);
  const [supabaseToken, setSupabaseToken] = useState<string | null>(null);
  const [attendanceFilter, setAttendanceFilter] = useState<'ALL' | 'SITTING_OVER_PLAN' | 'INSIDE' | 'ALL_OVERSTAY'>('ALL');

  const sittingOverPlanCount = useMemo(() => {
    return todaysAttendance.filter((s: any) => s.isSittingOverPlan || (s.lastOut === 'Still In' && s.todayHrs > s.optedHrs)).length;
  }, [todaysAttendance]);

  const insideCount = useMemo(() => {
    return todaysAttendance.filter((s: any) => s.isInside || s.lastOut === 'Still In').length;
  }, [todaysAttendance]);

  const filteredAttendance = useMemo(() => {
    if (attendanceFilter === 'SITTING_OVER_PLAN') {
      return todaysAttendance.filter((s: any) => s.isSittingOverPlan || (s.lastOut === 'Still In' && s.todayHrs > s.optedHrs));
    }
    if (attendanceFilter === 'INSIDE') {
      return todaysAttendance.filter((s: any) => s.isInside || s.lastOut === 'Still In');
    }
    if (attendanceFilter === 'ALL_OVERSTAY') {
      return todaysAttendance.filter((s: any) => s.todayHrs > s.optedHrs);
    }
    return todaysAttendance;
  }, [todaysAttendance, attendanceFilter]);

  const router = useRouter();

  // Obtain authenticated token for secure private Realtime channels
  useEffect(() => {
    const unsubscribe = auth.onIdTokenChanged(async (user) => {
      if (user) {
        try {
          const idToken = await user.getIdToken();
          const res = await fetch('/api/auth/supabase-token', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ idToken })
          });
          const data = await res.json();
          if (data.supabaseToken) {
            setSupabaseToken(data.supabaseToken);
          } else {
            setSupabaseToken(idToken);
          }
        } catch (err) {
          console.error("Failed to fetch Supabase token for dashboard:", err);
        }
      } else {
        setSupabaseToken(null);
      }
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (!supabaseUrl || !supabaseKey || !library?.id) return;

    if (supabaseToken) {
      supabase.realtime.setAuth(supabaseToken);
    }

    let refreshTimeout: ReturnType<typeof setTimeout> | null = null;
    const debouncedRefresh = () => {
      if (refreshTimeout) clearTimeout(refreshTimeout);
      refreshTimeout = setTimeout(() => {
        if (document.visibilityState !== "hidden") {
          router.refresh();
        }
      }, 300);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        router.refresh();
      }
    };

    // 1. Listen to private broadcast from physical hardware & web scanner
    const scanBroadcastChannel = supabase
      .channel(`library_scans:${library.id}`, { config: { private: true } })
      .on(
        'broadcast',
        { event: 'scanner_update' },
        (payload) => {
          console.log('[Dashboard Realtime] scanner_update received:', payload.payload);
          debouncedRefresh();
        }
      )
      .subscribe();

    // 2. Also listen to postgres_changes as fallback
    const dbChangesChannel = supabase
      .channel(`dashboard-db-changes-${library.id}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'EntryLog', filter: `libraryId=eq.${library.id}` },
        debouncedRefresh
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'CheckinLog', filter: `libraryId=eq.${library.id}` },
        debouncedRefresh
      )
      .subscribe();
      
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      if (refreshTimeout) clearTimeout(refreshTimeout);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      supabase.removeChannel(scanBroadcastChannel);
      supabase.removeChannel(dbChangesChannel);
    };
  }, [library?.id, router, supabaseToken]);

  // Synchronize initial or server-provided chartData for default 30d view
  useEffect(() => {
    if (dateRange === "30d" && !customStart) {
      setActiveChartData(chartData);
    }
  }, [dateRange, customStart, chartData]);

  // Fetch analytics for custom or selected presets without chartData in dependencies
  useEffect(() => {
    if (dateRange === "30d" && !customStart) {
      return;
    }

    if (dateRange === "custom" && (!customStart || !customEnd)) {
      return;
    }

    const abortController = new AbortController();

    const fetchChartData = async () => {
      setIsLoadingChart(true);
      try {
        let start = new Date();
        let end = new Date();
        
        if (dateRange === "today") {
          start.setHours(0,0,0,0);
        } else if (dateRange === "7d") {
          start.setDate(start.getDate() - 6);
          start.setHours(0,0,0,0);
        } else if (dateRange === "3m") {
          start.setMonth(start.getMonth() - 3);
          start.setHours(0,0,0,0);
        } else if (dateRange === "custom") {
          start = new Date(customStart);
          end = new Date(customEnd);
          end.setHours(23, 59, 59, 999);
        }

        const startStr = start.toISOString().split('T')[0];
        const endStr = end.toISOString().split('T')[0];
        
        const res = await fetch(`/api/dashboard/analytics/bookings?start=${startStr}&end=${endStr}`, {
          signal: abortController.signal
        });
        if (!res.ok) throw new Error("Failed to fetch");
        
        const data = await res.json();
        
        const transformedData = data.days.map((d: any) => {
           const dateObj = new Date(d.date);
           return {
              name: dateObj.toLocaleDateString('en-IN', { month: 'short', day: 'numeric', timeZone: 'Asia/Kolkata' }),
              enrollments: d.newCount,
              renewals: d.renewalCount
           };
        });

        // Ensure at least 2 points so AreaChart renders correctly if it's "Today"
        if (transformedData.length === 1) {
           transformedData.unshift({
             name: "Start",
             enrollments: 0,
             renewals: 0
           });
        } else if (transformedData.length === 0 && dateRange === "today") {
           transformedData.push({ name: "Start", enrollments: 0, renewals: 0 });
           transformedData.push({ name: "End", enrollments: 0, renewals: 0 });
        }
        
        setActiveChartData(transformedData);
      } catch (e: any) {
        if (e?.name !== "AbortError") {
          console.error(e);
        }
      } finally {
        setIsLoadingChart(false);
      }
    };
    
    fetchChartData();

    return () => {
      abortController.abort();
    };
  }, [dateRange, customStart, customEnd]);

  // Prevent hydration mismatch
  const [mounted, setMounted] = useState(false);
  const [showInside, setShowInside] = useState(false);
  const studentsWidgetRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMounted(true);
    function handleClickOutside(event: MouseEvent) {
      if (studentsWidgetRef.current && !studentsWidgetRef.current.contains(event.target as Node)) {
        setShowInside(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  const handleExportCSV = () => {
    // Generate CSV for attendance
    const headers = ["Student", "First In", "Last Out", "Total Time", "Events"];
    const rows = todaysAttendance.map((s: any) => [
      s.name,
      s.firstIn,
      s.lastOut,
      s.totalHrs,
      s.events.map((e: any) => `${e.action} at ${e.time}`).join(" | ")
    ]);
    
    const csvContent = [
      headers.join(","),
      ...rows.map((row: any) => row.map((cell: any) => `"${cell}"`).join(","))
    ].join("\n");

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement("a");
    const url = URL.createObjectURL(blob);
    link.setAttribute("href", url);
    link.setAttribute("download", `attendance_${new Date().toISOString().split('T')[0]}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const unassignedRfidLogs = logs.filter((l: any) => 
    l.reason?.startsWith("Unregistered RFID") && 
    !/^Unregistered RFID:\s*0+$/i.test(l.reason)
  );

  return (
    <div className="w-full space-y-8 font-sans pb-10">
      {/* Today header: one bold brand-blue band, the library's own photo
          behind a dark wash, and the three numbers that matter right now. */}
      <section className="relative overflow-hidden rounded-2xl bg-primary text-primary-foreground rise-in">
        {library.photos?.[0] ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={library.photos?.[0]} alt="" aria-hidden="true" className="absolute inset-0 h-full w-full object-cover" />
            <div className="absolute inset-0 bg-gradient-to-r from-slate-950/85 via-slate-950/70 to-slate-950/40" />
          </>
        ) : null}
        <div className="relative px-6 py-7 sm:px-8 sm:py-8">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <p className="text-[14px] text-white/80">
                {new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}
              </p>
              <h1 className="mt-1 font-heading text-[32px] sm:text-[40px] font-semibold leading-[1.05] tracking-[-0.03em] text-white">
                {(() => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; })()}, {library.name}
              </h1>
            </div>
            <Link href="/dashboard/students" className="inline-flex h-10 items-center gap-2 self-start rounded-lg bg-white px-4 text-[14px] font-semibold text-slate-900 hover:bg-white/90 transition-colors">
              + New booking
            </Link>
          </div>

          <dl className="mt-8 grid grid-cols-3 gap-4 sm:gap-6">
            <div className="relative" ref={studentsWidgetRef}>
              <dt className="text-[13px] text-white/75">Inside now</dt>
              <dd className="mt-1 font-heading text-[36px] sm:text-[56px] font-semibold leading-none tracking-[-0.04em]"><CountUp value={studentsInside.length} /></dd>
              <button type="button" onClick={() => setShowInside(!showInside)} aria-expanded={showInside} className="mt-2 text-[13px] text-white/85 underline-offset-4 hover:underline">
                Who&rsquo;s inside &rarr;
              </button>
          {showInside && (
            <div className="absolute top-full left-0 mt-2 text-foreground w-64 bg-card border border-border rounded-xl shadow-lg p-3 z-50 flex flex-col gap-2 max-h-96 overflow-y-auto">
              <div className="flex justify-between items-center mb-2 px-2">
                <span className="text-[13px] font-medium text-muted-foreground">Inside now</span>
                <button onClick={() => setShowInside(false)} aria-label="Close" className="text-slate-400 hover:text-slate-900"><MoreHorizontal className="w-4 h-4" /></button>
              </div>
              {studentsInside.length === 0 && <div className="text-sm text-slate-500 text-center py-4">No one inside</div>}
              {studentsInside.map((student: any) => (
                <Link key={student.id} href={`/dashboard/students?search=${student.phone}`} className="flex items-center gap-3 w-full p-2 rounded-2xl hover:bg-slate-50 transition-colors text-left group">
                  <div className="w-10 h-10 rounded-full bg-slate-100 flex items-center justify-center font-semibold text-slate-600 border border-slate-200 shrink-0">
                     {student.name.substring(0, 2).toUpperCase()}
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-slate-900 group-hover:text-primary transition-colors line-clamp-1">{student.name}</div>
                    <div className="text-xs font-semibold text-slate-400">View Profile &rarr;</div>
                  </div>
                </Link>
              ))}
            </div>
          )}

            </div>
            <div>
              <dt className="text-[13px] text-white/75">Seats booked</dt>
              <dd className="mt-1 font-heading text-[36px] sm:text-[56px] font-semibold leading-none tracking-[-0.04em]"><CountUp value={bookedSeats} /><span className="text-[16px] sm:text-[24px] text-white/70 tracking-normal"> / {totalSeats}</span></dd>
              <Link href="/dashboard/seats" className="mt-2 inline-block text-[13px] text-white/85 underline-offset-4 hover:underline">{occupancyPercentage}% of seats &rarr;</Link>
            </div>
            <div>
              <dt className="text-[13px] text-white/75">Active students</dt>
              <dd className="mt-1 font-heading text-[36px] sm:text-[56px] font-semibold leading-none tracking-[-0.04em]"><CountUp value={studentCount} /></dd>
              <Link href="/dashboard/students" className="mt-2 inline-block text-[13px] text-white/85 underline-offset-4 hover:underline">All students &rarr;</Link>
            </div>
          </dl>
        </div>
      </section>

      <NeedsAttention
        items={[
          { key: 'approvals', count: pendingApprovals.length, label: pendingApprovals.length === 1 ? 'booking request waiting for approval' : 'booking requests waiting for approval', href: '/dashboard/approvals' },
          { key: 'expiring', count: expiringCount, label: expiringCount === 1 ? 'plan ends in the next 3 days' : 'plans end in the next 3 days', href: '/dashboard/students?filter=expiring' },
          { key: 'queries', count: pendingQueries, label: pendingQueries === 1 ? 'new query in the last 7 days' : 'new queries in the last 7 days', href: '/dashboard/queries' },
        ]}
      />

      {/* Seat grid: which seats have a running booking right now */}
      {seatLayout?.length > 0 && (
        <section aria-label="Seats booked" className="rounded-xl border border-border bg-card shadow-sm rise-in" style={{ ['--rise-delay' as string]: '60ms' }}>
          <div className="flex items-center justify-between px-5 pt-4">
            <h2 className="text-[17px] font-semibold text-foreground tracking-tight">Seats</h2>
            <Link href="/dashboard/seats" className="text-[13px] font-medium text-muted-foreground hover:text-foreground">Manage seats &rarr;</Link>
          </div>
          <div className="px-3 pb-4">
            <LiveSeatMap library={{ seats: seatLayout }} occupiedSeatIds={bookedSeatIds} compactMode />
          </div>
        </section>
      )}

      {/* Unassigned RFID Quick Assignment Banner */}
      {unassignedRfidLogs.length > 0 && (
        <div className="bg-gradient-to-r from-blue-500/10 via-indigo-500/10 to-purple-500/10 border-2 border-primary/40 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-sm animate-in fade-in slide-in-from-top-2">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-xl flex items-center justify-center text-primary shrink-0">
              <CreditCard className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold px-2 py-0.5 rounded bg-primary text-white tracking-wide uppercase">New Card Scanned</span>
                <span className="text-xs font-mono text-muted-foreground">{new Date(unassignedRfidLogs[0].timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
              </div>
              <p className="font-semibold text-slate-900 mt-1">
                RFID Tag: <code className="bg-muted px-2 py-0.5 rounded font-mono text-primary font-semibold text-sm">{unassignedRfidLogs[0].reason.replace("Unregistered RFID:", "").trim()}</code>
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">An unregistered RFID card was scanned at the machine. Tap below to assign it immediately.</p>
            </div>
          </div>
          <button
            onClick={() => setRfidTagToAssign(unassignedRfidLogs[0].reason.replace("Unregistered RFID:", "").trim())}
            className="w-full sm:w-auto px-5 py-2.5 bg-primary text-white font-semibold text-sm rounded-xl shadow-md hover:opacity-90 active:scale-95 transition-all whitespace-nowrap"
          >
            Assign to Student
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 mt-6 items-start">
         
         <div className="xl:col-span-2 flex flex-col gap-6">
            
            {/* Admissions Chart */}
            <div className="bg-card border border-border rounded-xl shadow-sm overflow-hidden rise-in">
                <div className="px-6 pt-5 pb-3 flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                  <div>
                    <h2 className="text-[17px] font-semibold text-foreground tracking-tight">Admissions</h2>
                    <p className="mt-1 flex items-center gap-4 text-[13px] text-muted-foreground">
                      <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-primary" aria-hidden="true" />New</span>
                      <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-slate-400" aria-hidden="true" />Renewals</span>
                    </p>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-3">
                    <select
                      aria-label="Chart period"
                      className="bg-white border border-slate-200 text-slate-700 text-sm font-semibold rounded-xl px-4 py-2.5 shadow-sm focus:outline-none focus:ring-2 focus:ring-primary/20 appearance-none pr-8 cursor-pointer relative"
                      style={{ backgroundImage: 'url("data:image/svg+xml;charset=US-ASCII,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%22292.4%22%20height%3D%22292.4%22%3E%3Cpath%20fill%3D%22%2394a3b8%22%20d%3D%22M287%2069.4a17.6%2017.6%200%200%200-13-5.4H18.4c-5%200-9.3%201.8-12.9%205.4A17.6%2017.6%200%200%200%200%2082.2c0%205%201.8%209.3%205.4%2012.9l128%20127.9c3.6%203.6%207.8%205.4%2012.8%205.4s9.2-1.8%2012.8-5.4L287%2095c3.5-3.5%205.4-7.8%205.4-12.8%200-5-1.9-9.2-5.4-12.8z%22%2F%3E%3C%2Fsvg%3E")', backgroundRepeat: 'no-repeat', backgroundPosition: 'right 0.7rem top 50%', backgroundSize: '0.65rem auto' }}
                      value={dateRange}
                      onChange={(e) => setDateRange(e.target.value)}
                    >
                      <option value="today">Today</option>
                      <option value="7d">Last 7 Days</option>
                      <option value="30d">Last 30 Days</option>
                      <option value="3m">Last 3 Months</option>
                      <option value="custom">Custom Range</option>
                    </select>

                    {dateRange === "custom" && (
                      <div className="flex items-center gap-2">
                        <input
                          type="date"
                          className="bg-white border border-slate-200 text-slate-700 text-sm font-semibold rounded-xl px-3 py-2 shadow-sm focus:outline-none focus:ring-2 focus:ring-primary/20"
                          value={customStart}
                          onChange={(e) => setCustomStart(e.target.value)}
                        />
                        <span className="text-slate-400 font-medium">to</span>
                        <input
                          type="date"
                          className="bg-white border border-slate-200 text-slate-700 text-sm font-semibold rounded-xl px-3 py-2 shadow-sm focus:outline-none focus:ring-2 focus:ring-primary/20"
                          value={customEnd}
                          onChange={(e) => setCustomEnd(e.target.value)}
                        />
                      </div>
                    )}
                  </div>
                </div>
                <div className="px-4 pb-5 h-[320px] w-full relative">
                  {!isLoadingChart && activeChartData.every((d: any) => !d.enrollments && !d.renewals) && (
                    <div className="absolute inset-0 z-10 flex items-center justify-center">
                      <p className="rounded-lg bg-card px-4 py-2 text-[14px] text-muted-foreground">No bookings in this period</p>
                    </div>
                  )}
                  {isLoadingChart && (
                    <div className="absolute inset-0 bg-white/50 backdrop-blur-[1px] flex items-center justify-center z-10">
                      <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin"></div>
                    </div>
                  )}
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={activeChartData} margin={{ top: 10, right: 0, left: -20, bottom: 0 }}>
                      <defs>
                        <linearGradient id="colorEnrollments" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="var(--color-primary)" stopOpacity={0.35}/>
                          <stop offset="100%" stopColor="var(--color-primary)" stopOpacity={0}/>
                        </linearGradient>
                        <linearGradient id="colorRenewals" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#94a3b8" stopOpacity={0.2}/>
                          <stop offset="95%" stopColor="#94a3b8" stopOpacity={0}/>
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                      <XAxis 
                        dataKey="name" 
                        axisLine={false} 
                        tickLine={false} 
                        tick={{ fontSize: 12, fill: '#94a3b8', fontWeight: 600 }} 
                        dy={10}
                      />
                      <YAxis 
                        axisLine={false} 
                        tickLine={false} 
                        tick={{ fontSize: 12, fill: '#94a3b8', fontWeight: 600 }}
                        allowDecimals={false}
                      />
                      <Tooltip 
                        content={({ active, payload }) => {
                          if (active && payload && payload.length) {
                            return (
                              <div className="bg-slate-900 text-white text-sm font-medium px-4 py-3 rounded-lg shadow-xl border border-slate-800">
                                <p className="text-slate-400 text-xs font-semibold mb-2 border-b border-slate-700 pb-2">{payload[0].payload.name}</p>
                                <div className="flex flex-col gap-1.5">
                                   <div className="flex items-center gap-3 justify-between">
                                     <span className="flex items-center gap-1.5 text-slate-300 text-xs font-semibold"><div className="w-2 h-2 rounded-full bg-primary" /> New Enrollments</span>
                                     <span className="font-semibold">{payload[0]?.value || 0}</span>
                                   </div>
                                   <div className="flex items-center gap-3 justify-between">
                                     <span className="flex items-center gap-1.5 text-slate-300 text-xs font-semibold"><div className="w-2 h-2 rounded-full bg-slate-400" /> Renewals</span>
                                     <span className="font-semibold">{payload[1]?.value || 0}</span>
                                   </div>
                                </div>
                              </div>
                            );
                          }
                          return null;
                        }}
                        cursor={{ stroke: '#cbd5e1', strokeWidth: 1, strokeDasharray: '4 4' }}
                      />
                      <Area 
                        type="monotoneX" 
                        dataKey="enrollments" 
                        stroke="var(--color-primary)" 
                        strokeWidth={2.5}
                        fillOpacity={1} 
                        fill="url(#colorEnrollments)" 
                        activeDot={{ r: 5, strokeWidth: 0, fill: 'var(--color-primary)' }}
                      />
                      <Area 
                        type="monotoneX" 
                        dataKey="renewals" 
                        stroke="#94a3b8" 
                        strokeWidth={2}
                        fillOpacity={1} 
                        fill="url(#colorRenewals)" 
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
            </div>

            {/* Today's Attendance */}
            <div className="bg-card border border-border rounded-xl shadow-sm rise-in flex flex-col overflow-hidden">
                <div className="px-6 pt-5 pb-4 border-b border-border flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                   <div>
                     <h2 className="text-[17px] font-semibold text-foreground tracking-tight">Attendance today</h2>
                     <p className="text-[13px] font-semibold text-slate-500 mt-1">
                       {filteredAttendance.length} {attendanceFilter === 'ALL' ? 'students recorded today' : 'matching filter'}
                     </p>
                   </div>
                   
                   {/* Beside Daily Attendance: Filter Controls */}
                   <div className="flex flex-wrap items-center gap-2">
                     <button 
                       onClick={() => setAttendanceFilter('ALL')} 
                       className={`text-xs font-semibold px-3 py-2 rounded-xl border transition-all ${
                         attendanceFilter === 'ALL' 
                           ? 'bg-slate-900 text-white border-slate-900 shadow-sm' 
                           : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                       }`}
                     >
                       All ({todaysAttendance.length})
                     </button>

                     <button 
                       onClick={() => setAttendanceFilter('SITTING_OVER_PLAN')} 
                       className={`text-xs font-semibold px-3.5 py-2 rounded-xl border transition-all flex items-center gap-1.5 ${
 attendanceFilter === 'SITTING_OVER_PLAN' 
 ? 'bg-rose-600 text-white border-rose-600 shadow-md ring-2 ring-rose-200' 
 : sittingOverPlanCount > 0 
 ? ' text-rose-700 border-rose-300 hover:bg-rose-100 animate-pulse' 
 : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
 }`}
                       title="Students currently inside the library who have exceeded their plan hours today"
                     >
                       <span>⚠️ Sitting Over Plan</span>
                       <span className={`px-1.5 py-0.2 rounded-full text-xs font-semibold ${
                         attendanceFilter === 'SITTING_OVER_PLAN' 
                           ? 'bg-white/25 text-white' 
                           : sittingOverPlanCount > 0 
                           ? 'bg-rose-200 text-rose-800' 
                           : 'bg-slate-100 text-slate-600'
                       }`}>
                         {sittingOverPlanCount}
                       </span>
                     </button>

                     <button 
                       onClick={() => setAttendanceFilter('INSIDE')} 
                       className={`text-xs font-semibold px-3 py-2 rounded-xl border transition-all flex items-center gap-1.5 ${
                         attendanceFilter === 'INSIDE' 
                           ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm' 
                           : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                       }`}
                     >
                       <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                       <span>Inside ({insideCount})</span>
                     </button>

                     <button onClick={handleExportCSV} className="text-[13px] font-semibold text-slate-700 bg-white border border-slate-200 px-4 py-2 rounded-xl shadow-[0_2px_10px_rgba(0,0,0,0.04)] hover:bg-slate-50 hover:shadow-[0_4px_15px_rgba(0,0,0,0.06)] transition-all">Export CSV</button>
                   </div>
                </div>
                <div tabIndex={0} role="region" aria-label="Today's attendance" className="p-0 overflow-x-auto overflow-y-auto w-full max-h-[500px]">
                   <table className="w-full text-left table-fixed border-collapse min-w-[900px]">
                      <thead className="bg-white sticky top-0 z-20 shadow-sm">
                        <tr>
                          <th className="w-[40%] px-8 py-5 text-xs font-semibold text-slate-400 border-b border-slate-100">Student</th>
                          <th className="w-[15%] px-8 py-5 text-xs font-semibold text-slate-400 border-b border-slate-100">First In</th>
                          <th className="w-[15%] px-8 py-5 text-xs font-semibold text-slate-400 border-b border-slate-100">Last Out</th>
                          <th className="w-[15%] px-8 py-5 text-xs font-semibold text-slate-400 border-b border-slate-100">Daily Avg</th>
                          <th className="w-[15%] px-8 py-5 text-xs font-semibold text-slate-400 border-b border-slate-100">Today</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                  {filteredAttendance.length === 0 && (
                    <tr><td colSpan={5} className="px-8 py-12 text-center text-sm font-semibold text-slate-500">
                      {attendanceFilter === 'SITTING_OVER_PLAN' 
                        ? '🎉 No students currently sitting over their plan limit!' 
                        : attendanceFilter === 'INSIDE' 
                        ? 'No students currently inside the library' 
                        : 'No attendance records today'}
                    </td></tr>
                  )}
                  {filteredAttendance.map((student: any) => {
                    const isExpanded = expandedStudent === student.name;
                    const isSittingOver = student.isSittingOverPlan || (student.lastOut === 'Still In' && student.todayHrs > student.optedHrs);
                    const isOverstayToday = (student.todayHrs - student.optedHrs) > 0;
                    return (
                      <React.Fragment key={student.name}>
                        <tr 
                          onClick={() => setExpandedStudent(isExpanded ? null : student.name)}
                          className={`transition-colors cursor-pointer group ${
                            isSittingOver 
                              ? 'bg-rose-50/40 hover:bg-rose-50/70 border-l-4 border-l-rose-500' 
                              : 'bg-white hover:bg-slate-50/50'
                          }`}
                        >
                          <td className="px-8 py-5">
                            <div 
                              className="flex items-center gap-4 hover:bg-slate-50/80 p-1.5 -m-1.5 rounded-lg transition-colors"
                              onClick={(e) => {
                                e.stopPropagation();
                                setProfileStudentId(student.studentId);
                              }}
                            >
                              <div className="w-10 h-10 rounded-full bg-slate-100 flex items-center justify-center font-semibold text-slate-600 border border-slate-200 shrink-0 overflow-hidden">
                                {student.image ? (
                                  <img src={student.image} alt={student.name} className="w-full h-full object-cover" />
                                ) : (
                                  student.name.substring(0, 2).toUpperCase()
                                )}
                              </div>
                              <div>
                                <div className="flex items-center gap-2 flex-wrap">
                                  <div className="text-[15px] font-semibold text-slate-900 group-hover:text-primary transition-colors">{student.name}</div>
                                  <span className="text-xs font-semibold bg-slate-100 text-slate-500 px-2 py-0.5 rounded-full">{student.optedStr} limit</span>
                                  {isSittingOver && (
                                    <span className="text-xs font-semibold text-rose-700 border border-rose-300 px-2 py-0.5 rounded-full flex items-center gap-1 shadow-2xs">
                                      <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse" />
                                      Sitting Over Plan
                                    </span>
                                  )}
                                </div>
                                <div className="text-[13px] font-semibold text-slate-500 mt-0.5">{student.phone}</div>
                              </div>
                            </div>
                          </td>
                          <td className="px-8 py-5">
                            <div className="text-[14px] font-semibold text-slate-900">{student.firstIn}</div>
                          </td>
                          <td className="px-8 py-5">
                            <div className="text-[14px] font-semibold text-slate-400">
                              {student.lastOut === 'Still In' ? (
                                <span className="inline-flex items-center gap-1.5 text-emerald-600 font-semibold">
                                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                                  Still In
                                </span>
                              ) : (
                                student.lastOut
                              )}
                            </div>
                          </td>
                          <td className="px-8 py-5">
                            <div className={`flex flex-col`}>
                              <span className={`text-[14px] font-semibold ${student.overstayHrs > 0 ? 'text-rose-600' : 'text-slate-900'}`}>{student.avgStr}</span>
                              {student.overstayHrs > 0 && (
                                <span className="text-xs font-semibold text-rose-500">Overstay Avg</span>
                              )}
                            </div>
                          </td>
                          <td className="px-8 py-5">
                            <div className="flex items-start justify-between w-full">
                              <div className="flex flex-col">
                                <span className={`text-[14px] font-semibold ${isOverstayToday ? 'text-rose-600' : 'text-slate-700'}`}>
                                  {student.totalHrs}
                                </span>
                                {isOverstayToday && (
                                  <span className="text-xs font-semibold text-rose-600 bg-rose-100/70 border border-rose-200 px-1.5 py-0.5 rounded-md mt-1 w-fit">
                                    {isSittingOver ? '⚠️ Sitting Overstay' : 'Overstayed'}
                                  </span>
                                )}
                              </div>
                              <button className="text-[13px] font-semibold text-slate-400 group-hover:text-primary flex items-center transition-colors mt-0.5">
                                 <ChevronDown className={`w-5 h-5 transition-transform duration-300 ${isExpanded ? 'rotate-180 text-primary' : ''}`} />
                              </button>
                            </div>
                          </td>
                        </tr>
                        
                        {isExpanded && (
                          <tr className="bg-slate-50/50 border-b-2 border-slate-100">
                            <td colSpan={5} className="px-8 py-6 relative">
                                <div className="absolute left-[3.25rem] top-0 bottom-10 w-0.5 bg-slate-200 rounded-b-full z-0"></div>
                                
                                <div className="pl-10 pr-0 relative z-10 w-full">
                                  <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden w-full">
                                    <div 
                                      className="overflow-x-auto relative px-8 py-6"
                                      style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
                                    >
                                      <style>{`
                                        .scrollbar-hide::-webkit-scrollbar { display: none; }
                                      `}</style>
                                      <div className="min-w-max flex items-start gap-12 relative scrollbar-hide">
                                        <div className="absolute top-[13px] left-4 right-4 h-0.5 bg-slate-200 z-0"></div>
                                        
                                        {student.events.map((ev: any, i: number) => (
                                          <div key={i} className={`relative flex flex-col items-center gap-3 bg-white px-2 shrink-0 z-10 ${ev.type === 'pending' ? 'opacity-50' : ''}`}>
                                             <span className={`text-xs tracking-wider font-semibold px-3 py-1 rounded-full border-2 border-white shadow-sm
 ${ev.type === 'in' ? ' text-emerald-700' : 
 ev.type === 'out' ? 'bg-slate-200 text-slate-600' : 
 'bg-slate-100 text-slate-400 border-dashed'}
 `}>
                                               {ev.action}
                                             </span>
                                             <span className={`text-[13px] font-semibold ${ev.type === 'pending' ? 'text-slate-400' : 'text-slate-900'}`}>{ev.time}</span>
                                             
                                             {i < student.events.length - 1 && (
                                              <div className="absolute left-full top-0 h-[26px] w-12 flex items-center justify-center bg-white z-10">
                                                <ArrowRight className="w-4 h-4 text-slate-400" />
                                              </div>
                                             )}
                                          </div>
                                        ))}
                                      </div>
                                    </div>
                                  </div>
                                </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
                    </table>
                </div>
            </div>

            {/* Transactions: latest 8, the rest live in Financials */}
            <div className="bg-card border border-border rounded-xl shadow-sm flex flex-col overflow-hidden rise-in">
               <div className="px-6 pt-5 pb-4 flex justify-between items-end gap-4">
                  <div>
                    <h2 className="text-[17px] font-semibold text-foreground tracking-tight">Money in today</h2>
                    <p className="mt-1 font-heading text-[36px] font-semibold leading-none tracking-[-0.03em] text-foreground"><CountUp value={todaysTransactions.reduce((acc: number, tx: any) => acc + tx.amount, 0)} format={(n) => '₹' + Math.round(n).toLocaleString('en-IN')} /></p>
                    <p className="mt-1 text-[13px] text-muted-foreground">{todaysTransactions.length === 1 ? '1 payment' : `${todaysTransactions.length} payments`}</p>
                  </div>
                  <Link href="/dashboard/financials" className="text-[13px] font-medium text-muted-foreground hover:text-foreground">View all &rarr;</Link>
               </div>
               {todaysTransactions.length === 0 ? (
                 <p className="border-t border-border px-6 py-5 text-[14px] text-muted-foreground">No payments yet today.</p>
               ) : (
                 <ul className="border-t border-border divide-y divide-border">
                   {todaysTransactions.slice(0, 8).map((tx: any) => (
                     <li key={tx.id} className="flex items-center justify-between gap-4 px-6 py-3 hover:bg-muted/40 transition-colors">
                       <div className="min-w-0">
                         <Link href={`/dashboard/students?search=${tx.phone}`} className="block truncate text-[15px] font-medium text-foreground hover:text-primary">{tx.student}</Link>
                         <p className="text-[13px] text-muted-foreground">{tx.time} · {tx.method}</p>
                       </div>
                       <span className="shrink-0 text-[15px] font-semibold tabular-nums text-foreground">₹{tx.amount.toLocaleString('en-IN')}</span>
                     </li>
                   ))}
                 </ul>
               )}
               {todaysTransactions.length > 8 && (
                 <Link href="/dashboard/financials" className="border-t border-border px-6 py-3 text-[14px] font-medium text-primary hover:bg-muted/40">
                   {`View ${todaysTransactions.length - 8} more in Financials →`}
                 </Link>
               )}
            </div>

         </div>

         {/* Right Sidebar */}
         <div className="flex flex-col gap-6 h-full">
            
            {/* Pending approvals: compact rows, one action */}
            <section className="bg-card rounded-xl shadow-sm border border-border flex flex-col overflow-hidden rise-in">
               <div className="px-5 pt-4 pb-3 flex justify-between items-center">
                  <h2 className="text-[17px] font-semibold text-foreground tracking-tight">Approvals</h2>
                  <Link href="/dashboard/approvals" className="text-[13px] font-medium text-muted-foreground hover:text-foreground">{pendingApprovals.length > 0 ? `${pendingApprovals.length} waiting →` : 'Open →'}</Link>
               </div>
               {pendingApprovals.length === 0 ? (
                 <p className="border-t border-border px-5 py-4 text-[14px] text-muted-foreground">No booking requests waiting.</p>
               ) : (
                 <ul className="border-t border-border divide-y divide-border max-h-[360px] overflow-y-auto">
                   {pendingApprovals.map((app: any) => (
                     <li key={app.id}>
                       <Link href="/dashboard/approvals" className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-muted/40 transition-colors">
                         <div className="min-w-0">
                           <p className="truncate text-[15px] font-medium text-foreground">{app.student}</p>
                           <p className="truncate text-[13px] text-muted-foreground">{app.plan} · {app.time}</p>
                         </div>
                         <span className="shrink-0 text-[13px] font-medium text-primary">Review &rarr;</span>
                       </Link>
                     </li>
                   ))}
                 </ul>
               )}
            </section>

            {/* Live access: who came in or went out, newest first */}
            <section className="bg-card border border-border rounded-xl shadow-sm flex flex-col overflow-hidden rise-in">
              <div className="px-5 pt-4 pb-3 flex items-center justify-between">
                <h2 className="text-[17px] font-semibold text-foreground tracking-tight flex items-center gap-2">
                  <span className="relative flex h-2 w-2" aria-hidden="true">
                    <span className="motion-safe:animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-500 opacity-60"></span>
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-600"></span>
                  </span>
                  Door activity
                </h2>
                <span className="text-[13px] text-muted-foreground">Today</span>
              </div>
              {liveAccess.length === 0 ? (
                <p className="border-t border-border px-5 py-4 text-[14px] text-muted-foreground">No one has come in or gone out yet today.</p>
              ) : (
                <ul className="border-t border-border divide-y divide-border max-h-[420px] overflow-y-auto">
                  {liveAccess.map((log: any) => (
                    <li key={log.id} className="flex items-center gap-3 px-5 py-3">
                      <span className="w-14 shrink-0 text-[13px] tabular-nums text-muted-foreground">{log.time}</span>
                      <Link href={`/dashboard/students?search=${log.phone}`} className="min-w-0 flex-1 truncate text-[15px] font-medium text-foreground hover:text-primary">{log.name}</Link>
                      <span className={`shrink-0 text-[13px] font-medium ${log.action === 'CHECK_IN' ? 'text-emerald-700' : log.action === 'DENIED' ? 'text-red-700' : 'text-muted-foreground'}`}>
                        {log.action === 'CHECK_IN' ? 'Came in' : log.action === 'DENIED' ? 'Denied' : 'Went out'}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* Recent bookings */}
            <section className="bg-card rounded-xl shadow-sm border border-border flex flex-col overflow-hidden rise-in">
               <div className="px-5 pt-4 pb-3 flex justify-between items-center">
                   <h2 className="text-[17px] font-semibold text-foreground tracking-tight">Recent bookings</h2>
                   <Link href="/dashboard/students" className="text-[13px] font-medium text-muted-foreground hover:text-foreground">Students &rarr;</Link>
               </div>
               {recentActivity.length === 0 ? (
                 <p className="border-t border-border px-5 py-4 text-[14px] text-muted-foreground">No bookings yet.</p>
               ) : (
                 <ul className="border-t border-border divide-y divide-border max-h-[420px] overflow-y-auto">
                   {recentActivity.map((activity: any) => (
                     <li key={activity.id} className="flex items-center justify-between gap-3 px-5 py-3">
                       <div className="min-w-0">
                         <Link href={`/dashboard/students?search=${activity.phone}`} className="block truncate text-[15px] font-medium text-foreground hover:text-primary">{activity.student}</Link>
                         <p className="truncate text-[13px] text-muted-foreground">{activity.plan}</p>
                       </div>
                       <span className="shrink-0 text-[13px] text-muted-foreground">{activity.time}</span>
                     </li>
                   ))}
                 </ul>
               )}
            </section>
         </div>

      </div>

      {/* Door readers and the full entry log */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section className="bg-card rounded-xl border border-border shadow-sm flex flex-col overflow-hidden rise-in">
          <div className="px-5 pt-4 pb-3 flex items-center justify-between">
            <h2 className="text-[17px] font-semibold text-foreground tracking-tight">Door readers</h2>
            <Link href="/dashboard/hardware" className="text-[13px] font-medium text-muted-foreground hover:text-foreground">Manage &rarr;</Link>
          </div>
          {relays.length === 0 ? (
            <div className="border-t border-border px-5 py-4">
              <p className="text-[14px] text-muted-foreground">No door reader is linked to this library yet.</p>
              <Link href="/dashboard/hardware" className="mt-2 inline-block text-[14px] font-medium text-primary hover:underline">Link a door reader &rarr;</Link>
            </div>
          ) : (
            <ul className="border-t border-border divide-y divide-border">
              {relays.map((relay: any) => {
                const isOffline = relay.status !== 'ONLINE';
                const lastActive = Math.max(
                  relay.lastSeenAt ? new Date(relay.lastSeenAt).getTime() : 0,
                  relay.lastSync ? new Date(relay.lastSync).getTime() : 0
                );
                return (
                  <li key={relay.id} className="flex items-center justify-between gap-3 px-5 py-3">
                    <div className="min-w-0">
                      <p className="text-[15px] font-medium text-foreground">Reader {relay.nfcTagId || relay.id.substring(0, 6)}</p>
                      <p className="text-[13px] text-muted-foreground">
                        {isOffline ? `Last seen ${lastActive > 0 ? new Date(lastActive).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : 'never'}` : 'Working now'}
                      </p>
                    </div>
                    <span className={`flex shrink-0 items-center gap-1.5 text-[13px] font-medium ${isOffline ? 'text-red-700' : 'text-emerald-700'}`}>
                      <span className={`h-2 w-2 rounded-full ${isOffline ? 'bg-red-600' : 'bg-emerald-600'}`} aria-hidden="true" />
                      {isOffline ? 'Offline' : 'Online'}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="bg-card rounded-xl border border-border shadow-sm lg:col-span-2 overflow-hidden flex flex-col rise-in" style={{ ['--rise-delay' as string]: '60ms' }}>
          <div className="px-5 pt-4 pb-3 flex items-center justify-between">
            <h2 className="text-[17px] font-semibold text-foreground tracking-tight">Entry log</h2>
            <span className="text-[13px] text-muted-foreground">{logs.length === 1 ? '1 entry today' : `${logs.length} entries today`}</span>
          </div>
          {logs.length === 0 ? (
            <p className="border-t border-border px-5 py-4 text-[14px] text-muted-foreground">No entries yet today. Scans at the door and the web scanner show up here.</p>
          ) : (
            <ul className="border-t border-border divide-y divide-border max-h-[420px] overflow-y-auto">
              {logs.map((log: any) => (
                <li key={log.id} className="flex items-start gap-3 px-5 py-3">
                  <span className="w-14 shrink-0 pt-0.5 text-[13px] tabular-nums text-muted-foreground">
                    {new Date(log.timestamp).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}
                  </span>
                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => log.studentId && setProfileStudentId(log.studentId)}
                      className="block max-w-full truncate text-left text-[15px] font-medium text-foreground hover:text-primary"
                    >
                      {log.student?.name || 'Unknown card or student'}
                    </button>
                    {log.reason && log.status === 'DENIED' && <p className="text-[13px] text-muted-foreground">{log.reason}</p>}
                    {log.isOfflineSync && <p className="text-[13px] text-amber-700">Saved while the reader was offline</p>}
                    {log.reason?.startsWith("Unregistered RFID") && !/^Unregistered RFID:\s*0+$/i.test(log.reason) && (
                      <button
                        onClick={() => setRfidTagToAssign(log.reason?.replace("Unregistered RFID:", "").trim() ?? null)}
                        className="mt-1 text-[13px] font-medium text-primary hover:underline"
                      >
                        Assign this card to a student &rarr;
                      </button>
                    )}
                  </div>
                  <span className={`shrink-0 text-[13px] font-medium ${log.status === 'CHECK_IN' ? 'text-emerald-700' : log.status === 'DENIED' ? 'text-red-700' : 'text-muted-foreground'}`}>
                    {log.status === 'CHECK_IN' ? 'Came in' : log.status === 'DENIED' ? 'Denied' : log.status === 'CHECK_OUT' ? 'Went out' : log.status.replace('_', ' ').toLowerCase()}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <StudentProfileModal 
        studentId={profileStudentId}
        open={!!profileStudentId}
        onOpenChange={(open) => !open && setProfileStudentId(null)}
      />

      <AssignRFIDModal 
        rfidTag={rfidTagToAssign || ""}
        open={!!rfidTagToAssign}
        onOpenChange={(open) => {
          if (!open) setRfidTagToAssign(null);
        }}
        onSuccess={() => {
          router.refresh();
        }}
      />
    </div>
  );
}
