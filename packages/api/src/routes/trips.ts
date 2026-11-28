import { db } from "@ithaka/db";
import { pinVisits, pins, tripTravelers, trips } from "@ithaka/db/schema";
import { addStopSchema, canContribute, createTripSchema, updateTripSchema, updateVisitSchema } from "@ithaka/shared";
import { desc, eq } from "drizzle-orm";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import type { AppEnv } from "../context";
import { requireMembership } from "../context";
import { id } from "../ids";
import {
  TripError,
  addStopToTrip,
  assembleTrips,
  createTripWithStop,
  removeStop,
  tripPayload,
  updateVisitDates,
} from "../trip-data";

function rethrow(error: unknown): never {
  if (error instanceof TripError) throw new HTTPException(error.status, { message: error.message });
  throw error;
}

export const tripRoutes = new Hono<AppEnv>()
  .get("/circles/:circleId/scrapbook", async (c) => {
    const me = c.get("user");
    const circleId = c.req.param("circleId");
    await requireMembership(me.id, circleId);
    const tripRows = await db
      .select({ id: trips.id })
      .from(trips)
      .where(eq(trips.circleId, circleId))
      .orderBy(desc(trips.createdAt));
    return c.json({ trips: await assembleTrips(tripRows.map((trip) => trip.id)) });
  })
  .post("/pins/:pinId/trips", async (c) => {
    const me = c.get("user");
    const pinId = c.req.param("pinId");
    const pin = await db.query.pins.findFirst({ where: eq(pins.id, pinId) });
    if (!pin) throw new HTTPException(404, { message: "Pin not found" });
    const membership = await requireMembership(me.id, pin.circleId);
    if (!canContribute(membership.role)) {
      throw new HTTPException(403, { message: "You cannot add trips in this circle" });
    }
    const body = createTripSchema.parse(await c.req.json().catch(() => ({})));
    try {
      const tripId = body.tripId
        ? await addStopToTrip({
            tripId: body.tripId,
            pinId,
            startDate: body.startDate,
            endDate: body.endDate,
          })
        : await createTripWithStop({
            circleId: pin.circleId,
            pinId,
            userId: me.id,
            startDate: body.startDate,
            endDate: body.endDate,
            note: body.note,
            travelerIds: body.travelerIds,
          });
      if (body.tripId && body.note) {
        await db.update(trips).set({ note: body.note, updatedAt: new Date() }).where(eq(trips.id, tripId));
      }
      return c.json({ trip: await tripPayload(tripId) }, 201);
    } catch (error) {
      rethrow(error);
    }
  })
  .get("/trips/:tripId", async (c) => {
    const me = c.get("user");
    const tripId = c.req.param("tripId");
    const trip = await db.query.trips.findFirst({ where: eq(trips.id, tripId) });
    if (!trip) throw new HTTPException(404, { message: "Trip not found" });
    await requireMembership(me.id, trip.circleId);
    return c.json({ trip: await tripPayload(tripId) });
  })
  .patch("/trips/:tripId", async (c) => {
    const me = c.get("user");
    const tripId = c.req.param("tripId");
    const trip = await db.query.trips.findFirst({ where: eq(trips.id, tripId) });
    if (!trip) throw new HTTPException(404, { message: "Trip not found" });
    const membership = await requireMembership(me.id, trip.circleId);
    if (!canContribute(membership.role)) {
      throw new HTTPException(403, { message: "You cannot edit this scrapbook" });
    }
    const body = updateTripSchema.parse(await c.req.json());
    await db
      .update(trips)
      .set({
        note: body.note === undefined ? trip.note : body.note,
        coverPhotoId: body.coverPhotoId === undefined ? trip.coverPhotoId : body.coverPhotoId,
        updatedAt: new Date(),
      })
      .where(eq(trips.id, tripId));
    if (body.travelerIds) {
      await db.delete(tripTravelers).where(eq(tripTravelers.tripId, tripId));
      if (body.travelerIds.length) {
        await db.insert(tripTravelers).values(
          body.travelerIds.map((userId) => ({ id: id("trav"), tripId, userId })),
        );
      }
    }
    return c.json({ trip: await tripPayload(tripId) });
  })
  .post("/trips/:tripId/stops", async (c) => {
    const me = c.get("user");
    const tripId = c.req.param("tripId");
    const trip = await db.query.trips.findFirst({ where: eq(trips.id, tripId) });
    if (!trip) throw new HTTPException(404, { message: "Trip not found" });
    const membership = await requireMembership(me.id, trip.circleId);
    if (!canContribute(membership.role)) {
      throw new HTTPException(403, { message: "You cannot edit this trip" });
    }
    const body = addStopSchema.parse(await c.req.json());
    try {
      await addStopToTrip({
        tripId,
        pinId: body.pinId,
        startDate: body.startDate,
        endDate: body.endDate,
      });
    } catch (error) {
      rethrow(error);
    }
    return c.json({ trip: await tripPayload(tripId) }, 201);
  })
  .delete("/trips/:tripId/stops/:pinId", async (c) => {
    const me = c.get("user");
    const tripId = c.req.param("tripId");
    const pinId = c.req.param("pinId");
    const trip = await db.query.trips.findFirst({ where: eq(trips.id, tripId) });
    if (!trip) throw new HTTPException(404, { message: "Trip not found" });
    const membership = await requireMembership(me.id, trip.circleId);
    if (!canContribute(membership.role)) {
      throw new HTTPException(403, { message: "You cannot edit this trip" });
    }
    try {
      const result = await removeStop(tripId, pinId);
      return c.json({ ok: true, ...result });
    } catch (error) {
      rethrow(error);
    }
  })
  .patch("/pin-visits/:visitId", async (c) => {
    const me = c.get("user");
    const visitId = c.req.param("visitId");
    const body = updateVisitSchema.parse(await c.req.json());
    const visit = await db.query.pinVisits.findFirst({ where: eq(pinVisits.id, visitId) });
    if (!visit) throw new HTTPException(404, { message: "Visit not found" });
    const trip = await db.query.trips.findFirst({ where: eq(trips.id, visit.tripId) });
    if (!trip) throw new HTTPException(404, { message: "Trip not found" });
    const membership = await requireMembership(me.id, trip.circleId);
    if (!canContribute(membership.role)) {
      throw new HTTPException(403, { message: "You cannot edit this visit" });
    }
    try {
      await updateVisitDates(visitId, body);
    } catch (error) {
      rethrow(error);
    }
    return c.json({ trip: await tripPayload(trip.id) });
  });
