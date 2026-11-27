/** "1 day", "30 days". Keeps copy grammatical wherever a count is shown. */
export function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

/** Indian-grouped rupees without decimals: ₹1,20,000 */
export function formatRupees(amount: number): string {
  return `₹${Math.round(amount).toLocaleString("en-IN")}`;
}
