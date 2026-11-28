/** "1 day", "30 days". Keeps copy grammatical wherever a count is shown. */
export function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

/** Indian-grouped rupees without decimals: ₹1,20,000 */
export function formatRupees(amount: number): string {
  return `₹${Math.round(amount).toLocaleString("en-IN")}`;
}

/** "06:00" -> "6 am", "21:30" -> "9:30 pm". Returns the input unchanged if it is not HH:MM. */
export function formatClock(value: string): string {
  const m = /^(\d{1,2}):(\d{2})(:\d{2})?$/.exec(value.trim());
  // Only 24-hour "HH:MM" is converted; anything else ("10:00 PM") is shown as stored.
  if (!m || Number(m[1]) > 23) return value;
  const h = Number(m[1]);
  const min = m[2];
  const suffix = h >= 12 ? "pm" : "am";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return min === "00" ? `${h12} ${suffix}` : `${h12}:${min} ${suffix}`;
}

/** "6 am – 10 pm", or null when hours are not listed. */
export function formatHours(open?: string | null, close?: string | null): string | null {
  if (!open || !close) return null;
  return `${formatClock(open)} – ${formatClock(close)}`;
}

/**
 * Lowest starting price for a library card. Plans of 28+ days are compared per
 * month (a 90-day plan at ₹1,800 counts as ₹600 / month). With no monthly plans
 * the cheapest plan total is shown "/ plan". Returns null when there are no plans.
 */
export function startingPrice(
  plans: { price: number; validityDays: number }[]
): { amount: number; unit: "month" | "plan" } | null {
  if (!plans || plans.length === 0) return null;
  const monthly = plans.filter((p) => p.validityDays >= 28);
  if (monthly.length > 0) {
    const perMonth = monthly.map((p) => p.price / Math.max(1, Math.round(p.validityDays / 30)));
    return { amount: Math.round(Math.min(...perMonth)), unit: "month" };
  }
  return { amount: Math.min(...plans.map((p) => p.price)), unit: "plan" };
}

/** "23 Nov – 23 Dec" (adds the year only when the range crosses years). India time. */
export function formatDateRange(start: Date | string, end: Date | string): string {
  const s = new Date(start);
  const e = new Date(end);
  if (isNaN(s.getTime()) || isNaN(e.getTime())) return "";
  const sameYear = s.getFullYear() === e.getFullYear();
  const fmt = (d: Date, withYear: boolean) =>
    new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", ...(withYear ? { year: "numeric" } : {}), timeZone: "Asia/Kolkata" }).format(d);
  return `${fmt(s, !sameYear)} – ${fmt(e, !sameYear)}`;
}
