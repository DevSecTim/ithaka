import { db } from "@ithaka/db";
import { pinVisits, pinWishes, pins, trips, user } from "@ithaka/db/schema";
import {
  canContribute,
  canDeleteOthersContent,
  convertPinSchema,
  createPinSchema,
  updatePinSchema,
} from "@ithaka/shared";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import type { AppEnv } from "../context";
import { requireMembership } from "../context";
import { id } from "../ids";
import { TripError, addStopToTrip, assembleTrips, compareVisits, createTripWithStop, deleteEmptyTrips, syncPinStatus } from "../trip-data";

function rethrow(error: unknown): never {
  if (error instanceof TripError) throw new HTTPException(error.status, { message: error.message });
  throw error;
}

async function pinPayload(pinId: string) {
  const pin = await db.query.pins.findFirst({ where: eq(pins.id, pinId) });
  if (!pin) throw new HTTPException(404, { message: "Pin not found" });

  const wishes = await db
    .select({ userId: user.id, name: user.name, image: user.image })
    .from(pinWishes)
    .innerJoin(user, eq(pinWishes.userId, user.id))
    .where(eq(pinWishes.pinId, pinId));

  const visitRows = await db
    .select()
    .from(pinVisits)
    .where(eq(pinVisits.pinId, pinId))
    .orderBy(sql`${pinVisits.startDate} desc nulls last`, desc(pinVisits.createdAt));
  const assembled = await assembleTrips(visitRows.map((visit) => visit.tripId));
  const tripsById = new Map(assembled.map((trip) => [trip.id, trip]));
  const visits = visitRows.map((visit) => ({
    id: visit.id,
    pinId: visit.pinId,
    tripId: visit.tripId,
    startDate: visit.startDate,
    endDate: visit.endDate,
    trip: tripsById.get(visit.tripId) ?? null,
  }));

  return {
    ...pin,
    wishes,
    visits,
    latestVisit: visits[0] ? { startDate: visits[0].startDate, endDate: visits[0].endDate } : null,
    coverUrl: visits[0]?.trip?.coverUrl ?? null,
  };
}

export const pinRoutes = new Hono<AppEnv>()
  .get("/circles/:circleId/pins", async (c) => {
    const me = c.get("user");
    const circleId = c.req.param("circleId");
    await requireMembership(me.id, circleId);
    const status = c.req.query("status");
    const mine = c.req.query("mine") === "true";

    const rows = await db.select().from(pins).where(eq(pins.circleId, circleId));
    const filtered = rows.filter((pin) => {
      if (status && status !== "all" && pin.status !== status) return false;
      if (mine && pin.createdBy !== me.id) return false;
      return true;
    });

    const pinIds = filtered.map((p) => p.id);
    const visitRows =
      pinIds.length === 0 ? [] : await db.select().from(pinVisits).where(inArray(pinVisits.pinId, pinIds));
    const latestByPin = new Map<string, (typeof visitRows)[number]>();
    for (const visit of visitRows) {
      const current = latestByPin.get(visit.pinId);
      if (!current || compareVisits(visit, current) < 0) latestByPin.set(visit.pinId, visit);
    }
    const assembled = await assembleTrips([...latestByPin.values()].map((visit) => visit.tripId));
    const coverByTrip = new Map(assembled.map((trip) => [trip.id, trip.coverUrl]));

    const list = filtered.map((pin) => {
      const latest = latestByPin.get(pin.id);
      return {
        ...pin,
        latestVisit: latest ? { startDate: latest.startDate, endDate: latest.endDate } : null,
        coverUrl: latest ? (coverByTrip.get(latest.tripId) ?? null) : null,
      };
    });

    return c.json({ pins: list });
  })
  .post("/circles/:circleId/pins", async (c) => {
    const me = c.get("user");
    const circleId = c.req.param("circleId");
    const membership = await requireMembership(me.id, circleId);
    if (!canContribute(membership.role)) {
      throw new HTTPException(403, { message: "You cannot add pins in this circle" });
    }
    const body = createPinSchema.parse(await c.req.json());
    const pinId = id("pin");
    await db.insert(pins).values({
      id: pinId,
      circleId,
      lat: body.lat,
      lng: body.lng,
      placeName: body.placeName,
      countryCode: body.countryCode,
      status: body.status,
      note: body.note,
      createdBy: me.id,
    });
    if (body.status === "wishlist") {
      await db.insert(pinWishes).values({ id: id("wish"), pinId, userId: me.id });
    }
    if (body.status === "visited") {
      await createTripWithStop({
        circleId,
        pinId,
        userId: me.id,
        note: body.note,
      });
    }
    return c.json({ pin: await pinPayload(pinId) }, 201);
  })
  .get("/pins/:pinId", async (c) => {
    const me = c.get("user");
    const pinId = c.req.param("pinId");
    const pin = await db.query.pins.findFirst({ where: eq(pins.id, pinId) });
    if (!pin) throw new HTTPException(404, { message: "Pin not found" });
    await requireMembership(me.id, pin.circleId);
    return c.json({ pin: await pinPayload(pinId) });
  })
  .patch("/pins/:pinId", async (c) => {
    const me = c.get("user");
    const pinId = c.req.param("pinId");
    const pin = await db.query.pins.findFirst({ where: eq(pins.id, pinId) });
    if (!pin) throw new HTTPException(404, { message: "Pin not found" });
    const membership = await requireMembership(me.id, pin.circleId);
    if (!canContribute(membership.role)) {
      throw new HTTPException(403, { message: "You cannot edit pins in this circle" });
    }
    const body = updatePinSchema.parse(await c.req.json());
    await db
      .update(pins)
      .set({
        placeName: body.placeName ?? pin.placeName,
        status: body.status ?? pin.status,
        note: body.note === undefined ? pin.note : body.note,
        countryCode: body.countryCode === undefined ? pin.countryCode : body.countryCode,
        updatedAt: new Date(),
      })
      .where(eq(pins.id, pinId));
    await syncPinStatus(pinId);
    return c.json({ pin: await pinPayload(pinId) });
  })
  .delete("/pins/:pinId", async (c) => {
    const me = c.get("user");
    const pinId = c.req.param("pinId");
    const pin = await db.query.pins.findFirst({ where: eq(pins.id, pinId) });
    if (!pin) throw new HTTPException(404, { message: "Pin not found" });
    const membership = await requireMembership(me.id, pin.circleId);
    if (pin.createdBy !== me.id && !canDeleteOthersContent(membership.role)) {
      throw new HTTPException(403, { message: "You cannot remove this pin" });
    }
    const visits = await db.select({ tripId: pinVisits.tripId }).from(pinVisits).where(eq(pinVisits.pinId, pinId));
    await db.delete(pins).where(eq(pins.id, pinId));
    await deleteEmptyTrips(visits.map((visit) => visit.tripId));
    return c.json({ ok: true });
  })
  .post("/pins/:pinId/wish", async (c) => {
    const me = c.get("user");
    const pinId = c.req.param("pinId");
    const pin = await db.query.pins.findFirst({ where: eq(pins.id, pinId) });
    if (!pin) throw new HTTPException(404, { message: "Pin not found" });
    await requireMembership(me.id, pin.circleId);
    const existing = await db.query.pinWishes.findFirst({
      where: and(eq(pinWishes.pinId, pinId), eq(pinWishes.userId, me.id)),
    });
    if (existing) {
      await db.delete(pinWishes).where(eq(pinWishes.id, existing.id));
    } else {
      await db.insert(pinWishes).values({ id: id("wish"), pinId, userId: me.id });
    }
    return c.json({ pin: await pinPayload(pinId) });
  })
  .post("/pins/:pinId/visit", async (c) => {
    const me = c.get("user");
    const pinId = c.req.param("pinId");
    const pin = await db.query.pins.findFirst({ where: eq(pins.id, pinId) });
    if (!pin) throw new HTTPException(404, { message: "Pin not found" });
    const membership = await requireMembership(me.id, pin.circleId);
    if (!canContribute(membership.role)) {
      throw new HTTPException(403, { message: "You cannot convert this pin" });
    }
    const body = convertPinSchema.parse(await c.req.json().catch(() => ({})));
    try {
      if (body.tripId) {
        const trip = await db.query.trips.findFirst({ where: eq(trips.id, body.tripId) });
        if (!trip || trip.circleId !== pin.circleId) {
          throw new HTTPException(404, { message: "Trip not found" });
        }
        await addStopToTrip({
          tripId: trip.id,
          pinId,
          startDate: body.startDate,
          endDate: body.endDate,
        });
      } else {
        await createTripWithStop({
          circleId: pin.circleId,
          pinId,
          userId: me.id,
          startDate: body.startDate,
          endDate: body.endDate,
          note: body.note,
          travelerIds: body.travelerIds,
        });
      }
    } catch (error) {
      rethrow(error);
    }
    return c.json({ pin: await pinPayload(pinId) });
  });
