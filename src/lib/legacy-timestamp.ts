// Production timestamp-without-time-zone values are stipulated to be 5h30
// behind true UTC. Read-only conversion for new monitoring only; no data writes.
// Remove these conversions atomically with the rehearsed S1 +5h30 migration.
const LEGACY_OFFSET_MS = 330 * 60000;

export function utcFromLegacyTimestamp(value: Date): Date {
  return new Date(value.getTime() + LEGACY_OFFSET_MS);
}

export function legacyTimestampFromUtc(value: Date): Date {
  return new Date(value.getTime() - LEGACY_OFFSET_MS);
}

export function legacyAgeSeconds(value: Date, now = Date.now()): number {
  return Math.max(0, Math.floor((now - utcFromLegacyTimestamp(value).getTime()) / 1000));
}
