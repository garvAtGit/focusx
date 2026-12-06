/** Amenities a library can tick during onboarding or when an admin adds it. */
export const LIBRARY_AMENITIES = [
  "AC",
  "Wi-Fi",
  "RO Water",
  "Washroom",
  "Power Backup",
  "CCTV",
  "Locker",
  "Parking",
  "Tea/Coffee",
  "Security Guard",
  "Charging Points",
  "Silent Zone",
] as const;

/** Reads ticked amenities (`facility_<name>` checkboxes) from a form, keeping only known ones. */
export function amenitiesFromForm(formData: FormData): string[] {
  const known = new Set<string>(LIBRARY_AMENITIES);
  const out: string[] = [];
  formData.forEach((_value, key) => {
    if (key.startsWith("facility_")) {
      const name = key.slice("facility_".length);
      if (known.has(name)) out.push(name);
    }
  });
  return out;
}

/** Normalises an Indian mobile number to +91XXXXXXXXXX, or returns null. */
export function normaliseIndianPhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, "");
  const ten = digits.length === 12 && digits.startsWith("91") ? digits.slice(2) : digits.length === 11 && digits.startsWith("0") ? digits.slice(1) : digits;
  return /^[6-9]\d{9}$/.test(ten) ? `+91${ten}` : null;
}
