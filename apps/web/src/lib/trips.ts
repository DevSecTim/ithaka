import type { Trip } from "./types";

export function formatRange(start?: string | null, end?: string | null) {
  if (!start && !end) return "Dates not set";
  if (start && end && start !== end) return `${start} – ${end}`;
  return start || end || "Dates not set";
}

export function tripLabel(trip: Pick<Trip, "stops">) {
  const names = trip.stops.map((stop) => stop.placeName).filter(Boolean);
  if (names.length === 0) return "A trip";
  if (names.length <= 3) return names.join(", ");
  return `${names.slice(0, 2).join(", ")} +${names.length - 2}`;
}

export function tripSpan(trip: Pick<Trip, "stops">) {
  const starts = trip.stops.map((stop) => stop.startDate).filter((date): date is string => Boolean(date)).sort();
  const ends = trip.stops
    .map((stop) => stop.endDate || stop.startDate)
    .filter((date): date is string => Boolean(date))
    .sort();
  if (!starts.length && !ends.length) return "Undated";
  return formatRange(starts[0] ?? null, ends[ends.length - 1] ?? null);
}
