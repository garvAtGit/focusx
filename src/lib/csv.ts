export function csv(rows: Array<Array<string | number | bigint | null>>): string {
  return rows.map(row => row.map(value => {
    const raw = value == null ? '' : String(value);
    // Names or descriptions supplied by users must not become spreadsheet formulas.
    const safe = typeof value === 'string' && /^[=+@\-\t\r]/.test(raw) ? `'${raw}` : raw;
    return `"${safe.replaceAll('"', '""')}"`;
  }).join(',')).join('\r\n') + '\r\n';
}
