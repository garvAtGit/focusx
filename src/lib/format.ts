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
  const m = /^(\d{1,2}):(\d{2})/.exec(value.trim());
  if (!m) return value;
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
