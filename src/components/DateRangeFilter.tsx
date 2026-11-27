'use client'

import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { CalendarDays } from "lucide-react";

// Dates are India calendar days, matching how the report counts them.
function istDay(d: Date) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
}
function shiftMonths(day: string, months: number, dayOfMonth?: number) {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + months, dayOfMonth ?? d)).toISOString().slice(0, 10);
}

const PRESETS = [
  { id: 'today', label: 'Today' },
  { id: 'this_month', label: 'This month' },
  { id: 'last_month', label: 'Last month' },
  { id: 'last_3', label: 'Last 3 months' },
  { id: 'last_12', label: 'Last 12 months' },
] as const;

function presetRange(id: string): [string, string] {
  const today = istDay(new Date());
  switch (id) {
    case 'today': return [today, today];
    case 'last_month': return [shiftMonths(today, -1, 1), shiftMonths(today, 0, 0)];
    case 'last_3': return [shiftMonths(today, -2, 1), today];
    case 'last_12': {
      const start = new Date(`${today}T00:00:00Z`);
      start.setUTCDate(start.getUTCDate() - 364);
      return [start.toISOString().slice(0, 10), today];
    }
    default: return [shiftMonths(today, 0, 1), today];
  }
}

export default function DateRangeFilter() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const currentFrom = searchParams.get('from') || '';
  const currentTo = searchParams.get('to') || '';
  const [from, setFrom] = useState(currentFrom);
  const [to, setTo] = useState(currentTo);

  const active = PRESETS.find(({ id }) => {
    const [f, t] = presetRange(id);
    if (id === 'this_month' && !currentFrom && !currentTo) return true;
    return currentFrom === f && currentTo === t;
  })?.id;

  const applyDates = (f: string, t: string) => {
    const params = new URLSearchParams(searchParams.toString());
    if (f) params.set('from', f); else params.delete('from');
    if (t) params.set('to', t); else params.delete('to');
    params.delete('page');
    params.delete('expensePage');
    router.push(`?${params.toString()}`);
  };

  const applyPreset = (id: string) => {
    const [f, t] = presetRange(id);
    setFrom(f);
    setTo(t);
    applyDates(f, t);
  };

  return (
    <div className="flex flex-col xl:flex-row gap-3 xl:items-center justify-between w-full">
      <div role="group" aria-label="Report period" className="flex flex-wrap gap-1.5">
        {PRESETS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            onClick={() => applyPreset(id)}
            aria-pressed={active === id}
            className={`min-h-9 text-[13px] font-semibold px-3.5 rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-[#2D64F5] ${active === id ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300 hover:text-slate-900'}`}
          >
            {label}
          </button>
        ))}
      </div>

      <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); applyDates(from, to); }}>
        <CalendarDays className="w-4 h-4 text-slate-400" aria-hidden />
        <label className="sr-only" htmlFor="report-from">From</label>
        <input id="report-from" type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)}
          className="min-h-9 text-[13px] px-3 rounded-lg border border-slate-200 bg-white text-slate-800" />
        <span className="text-slate-400 text-[13px]">to</span>
        <label className="sr-only" htmlFor="report-to">To</label>
        <input id="report-to" type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)}
          className="min-h-9 text-[13px] px-3 rounded-lg border border-slate-200 bg-white text-slate-800" />
        <button type="submit" className="min-h-9 bg-[#2D64F5] text-white text-[13px] font-semibold px-4 rounded-lg hover:bg-[#2456d8] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2D64F5]">
          Apply
        </button>
      </form>
    </div>
  )
}
