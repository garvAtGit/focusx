"use client"

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"

type Day = { day: string; incomePaise: number; expensesPaise: number };

const rupees = (paise: number) => `₹${Math.round(paise / 100).toLocaleString('en-IN')}`;
const short = (paise: number) => {
  const r = paise / 100;
  if (r >= 100000) return `₹${(r / 100000).toFixed(r >= 1000000 ? 0 : 1)}L`;
  if (r >= 1000) return `₹${(r / 1000).toFixed(r >= 10000 ? 0 : 1)}k`;
  return `₹${Math.round(r)}`;
};
const label = (day: string, byMonth: boolean) => {
  const d = new Date(`${day}T00:00:00Z`);
  return d.toLocaleDateString('en-IN', byMonth ? { month: 'short', year: '2-digit', timeZone: 'UTC' } : { day: 'numeric', month: 'short', timeZone: 'UTC' });
};

/** Money in vs expenses per day, or per month for periods over ~2 months. */
export default function FinancialCharts({ days, from, to }: { days: Day[]; from: string; to: string }) {
  const start = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T00:00:00Z`);
  const span = Math.round((end.getTime() - start.getTime()) / 86_400_000) + 1;
  const byMonth = span > 62;

  // Fill empty days/months so the axis reads as a calendar.
  const buckets = new Map<string, Day>();
  const cursor = new Date(start);
  while (cursor <= end) {
    const key = byMonth ? cursor.toISOString().slice(0, 7) + '-01' : cursor.toISOString().slice(0, 10);
    if (!buckets.has(key)) buckets.set(key, { day: key, incomePaise: 0, expensesPaise: 0 });
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  for (const d of days) {
    const key = byMonth ? d.day.slice(0, 7) + '-01' : d.day;
    const b = buckets.get(key);
    if (b) { b.incomePaise += d.incomePaise; b.expensesPaise += d.expensesPaise; }
  }
  const data = [...buckets.values()].map((b) => ({ ...b, name: label(b.day, byMonth) }));
  const empty = data.every((d) => d.incomePaise === 0 && d.expensesPaise === 0);

  if (empty) {
    return <div className="h-[260px] flex items-center justify-center text-sm text-slate-500">No money in or expenses in this period.</div>;
  }

  return (
    <div className="h-[260px] w-full" role="img" aria-label={`Money in and expenses ${byMonth ? 'per month' : 'per day'}`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 4, left: 0, bottom: 0 }} barGap={2}>
          <CartesianGrid vertical={false} stroke="#eef0f3" />
          <XAxis dataKey="name" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: '#64748b' }} interval="preserveStartEnd" minTickGap={16} />
          <YAxis tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: '#64748b' }} tickFormatter={short} width={48} />
          <Tooltip
            cursor={{ fill: 'rgba(15,23,42,0.04)' }}
            formatter={(value: unknown, name: unknown) => [rupees(Number(value)), name === 'incomePaise' ? 'Money in' : 'Expenses']}
            labelStyle={{ fontWeight: 700, color: '#0f172a' }}
            contentStyle={{ borderRadius: 12, border: '1px solid #e2e8f0', fontSize: 12 }}
          />
          <Bar dataKey="incomePaise" fill="#16a34a" radius={[4, 4, 0, 0]} maxBarSize={28} />
          <Bar dataKey="expensesPaise" fill="#f43f5e" radius={[4, 4, 0, 0]} maxBarSize={28} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}
