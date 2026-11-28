import { db } from "@ithaka/db";
import { photos, pinVisits, pins, tripTravelers, trips, user } from "@ithaka/db/schema";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { id } from "./ids";
import { publicPhotoUrl } from "./storage";

export class TripError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 404 = 400,
  ) {
    super(message);
  }
}

type VisitRow = typeof pinVisits.$inferSelect;

export function compareVisits(a: Pick<VisitRow, "startDate" | "createdAt">, b: Pick<VisitRow, "startDate" | "createdAt">) {
  if (a.startDate && b.startDate && a.startDate !== b.startDate) return a.startDate < b.startDate ? 1 : -1;
  if (a.startDate && !b.startDate) return -1;
  if (!a.startDate && b.startDate) return 1;
  return a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0;
}

function assertDateOrder(startDate?: string | null, endDate?: string | null) {
  if (startDate && endDate && endDate < startDate) {
    throw new TripError("The end date is before the start date");
  }
}

export async function syncPinStatus(pinId: string) {
  const [visit] = await db.select({ id: pinVisits.id }).from(pinVisits).where(eq(pinVisits.pinId, pinId)).limit(1);
  await db
    .update(pins)
    .set({ status: visit ? "visited" : "wishlist", updatedAt: new Date() })
    .where(eq(pins.id, pinId));
}

export async function assembleTrips(tripIds: string[]) {
  const uniqueIds = [...new Set(tripIds)];
  if (uniqueIds.length === 0) return [];

  const tripRows = await db.select().from(trips).where(inArray(trips.id, uniqueIds));
  const stopRows = await db
    .select()
    .from(pinVisits)
    .where(inArray(pinVisits.tripId, uniqueIds))
    .orderBy(asc(pinVisits.sortOrder), asc(pinVisits.createdAt));
  const pinIds = [...new Set(stopRows.map((stop) => stop.pinId))];
  const pinRows = pinIds.length === 0 ? [] : await db.select().from(pins).where(inArray(pins.id, pinIds));
  const travelerRows = await db
    .select({
      tripId: tripTravelers.tripId,
      userId: user.id,
      name: user.name,
      image: user.image,
    })
    .from(tripTravelers)
    .innerJoin(user, eq(tripTravelers.userId, user.id))
    .where(inArray(tripTravelers.tripId, uniqueIds));
  const photoRows = await db
    .select()
    .from(photos)
    .where(inArray(photos.tripId, uniqueIds))
    .orderBy(asc(photos.sortOrder), asc(photos.createdAt));

  const pinsById = new Map(pinRows.map((pin) => [pin.id, pin]));
  const byId = new Map(
    tripRows.map((trip) => {
      const album = photoRows.filter((photo) => photo.tripId === trip.id);
      const cover = album.find((photo) => photo.id === trip.coverPhotoId) ?? album[0];
      const stops = stopRows
        .filter((stop) => stop.tripId === trip.id)
        .map((stop) => {
          const pin = pinsById.get(stop.pinId);
          return {
            id: stop.id,
            pinId: stop.pinId,
            placeName: pin?.placeName ?? "Unknown place",
            lat: pin?.lat ?? 0,
            lng: pin?.lng ?? 0,
            countryCode: pin?.countryCode ?? null,
            startDate: stop.startDate,
            endDate: stop.endDate,
            sortOrder: stop.sortOrder,
          };
        });
      return [
        trip.id,
        {
          ...trip,
          travelers: travelerRows.filter((traveler) => traveler.tripId === trip.id),
          photos: album.map((photo) => ({ ...photo, url: publicPhotoUrl(photo.storageKey) })),
          coverUrl: cover ? publicPhotoUrl(cover.storageKey) : null,
          stops,
        },
      ] as const;
    }),
  );

  return uniqueIds.flatMap((tripId) => {
    const trip = byId.get(tripId);
    return trip ? [trip] : [];
  });
}

export async function tripPayload(tripId: string) {
  const [trip] = await assembleTrips([tripId]);
  if (!trip) throw new TripError("Trip not found", 404);
  return trip;
}

export async function createTripWithStop(input: {
  circleId: string;
  pinId: string;
  userId: string;
  startDate?: string | null;
  endDate?: string | null;
  note?: string | null;
  travelerIds?: string[];
}) {
  assertDateOrder(input.startDate, input.endDate);
  const tripId = id("trip");
  await db.insert(trips).values({
    id: tripId,
    circleId: input.circleId,
    note: input.note,
    createdBy: input.userId,
  });
  await db.insert(pinVisits).values({
    id: id("visit"),
    pinId: input.pinId,
    tripId,
    startDate: input.startDate ?? null,
    endDate: input.endDate ?? null,
    sortOrder: 0,
  });
  const travelers = input.travelerIds?.length ? input.travelerIds : [input.userId];
  await db.insert(tripTravelers).values(travelers.map((userId) => ({ id: id("trav"), tripId, userId })));
  await syncPinStatus(input.pinId);
  return tripId;
}

export async function addStopToTrip(input: {
  tripId: string;
  pinId: string;
  startDate?: string | null;
  endDate?: string | null;
}) {
  const trip = await db.query.trips.findFirst({ where: eq(trips.id, input.tripId) });
  if (!trip) throw new TripError("Trip not found", 404);
  const pin = await db.query.pins.findFirst({ where: eq(pins.id, input.pinId) });
  if (!pin) throw new TripError("Pin not found", 404);
  if (pin.circleId !== trip.circleId) {
    throw new TripError("That place is in a different circle");
  }

  const existing = await db.query.pinVisits.findFirst({
    where: and(eq(pinVisits.tripId, input.tripId), eq(pinVisits.pinId, input.pinId)),
  });
  const startDate = input.startDate === undefined ? existing?.startDate : input.startDate;
  const endDate = input.endDate === undefined ? existing?.endDate : input.endDate;
  assertDateOrder(startDate, endDate);

  if (existing) {
    await db
      .update(pinVisits)
      .set({
        startDate: startDate ?? null,
        endDate: endDate ?? null,
        updatedAt: new Date(),
      })
      .where(eq(pinVisits.id, existing.id));
  } else {
    const current = await db
      .select({ sortOrder: pinVisits.sortOrder })
      .from(pinVisits)
      .where(eq(pinVisits.tripId, input.tripId))
      .orderBy(desc(pinVisits.sortOrder))
      .limit(1);
    await db.insert(pinVisits).values({
      id: id("visit"),
      pinId: input.pinId,
      tripId: input.tripId,
      startDate: startDate ?? null,
      endDate: endDate ?? null,
      sortOrder: (current[0]?.sortOrder ?? -1) + 1,
    });
  }
  await syncPinStatus(input.pinId);
  return trip.id;
}

export async function updateVisitDates(
  visitId: string,
  patch: { startDate?: string | null; endDate?: string | null },
) {
  const visit = await db.query.pinVisits.findFirst({ where: eq(pinVisits.id, visitId) });
  if (!visit) throw new TripError("Visit not found", 404);
  const startDate = patch.startDate === undefined ? visit.startDate : patch.startDate;
  const endDate = patch.endDate === undefined ? visit.endDate : patch.endDate;
  assertDateOrder(startDate, endDate);
  await db
    .update(pinVisits)
    .set({ startDate, endDate, updatedAt: new Date() })
    .where(eq(pinVisits.id, visitId));
  return visit;
}

export async function removeStop(tripId: string, pinId: string) {
  const visit = await db.query.pinVisits.findFirst({
    where: and(eq(pinVisits.tripId, tripId), eq(pinVisits.pinId, pinId)),
  });
  if (!visit) throw new TripError("That place is not on this trip", 404);
  await db.delete(pinVisits).where(eq(pinVisits.id, visit.id));
  await syncPinStatus(pinId);
  const [remaining] = await db.select({ id: pinVisits.id }).from(pinVisits).where(eq(pinVisits.tripId, tripId)).limit(1);
  if (!remaining) {
    await db.delete(trips).where(eq(trips.id, tripId));
    return { tripDeleted: true };
  }
  return { tripDeleted: false };
}

export async function deleteEmptyTrips(tripIds: string[]) {
  for (const tripId of [...new Set(tripIds)]) {
    const [remaining] = await db.select({ id: pinVisits.id }).from(pinVisits).where(eq(pinVisits.tripId, tripId)).limit(1);
    if (!remaining) await db.delete(trips).where(eq(trips.id, tripId));
  }
}
