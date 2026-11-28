"use client";

import { api } from "@/lib/api";
import { formatRange, tripLabel } from "@/lib/trips";
import type { Circle, Pin, Trip } from "@/lib/types";
import { useEffect, useState } from "react";

type Ranges = Record<string, { start: string; end: string }>;

function rangesFrom(trip: Trip | null | undefined): Ranges {
  return Object.fromEntries(
    (trip?.stops ?? []).map((stop) => [stop.id, { start: stop.startDate ?? "", end: stop.endDate ?? "" }]),
  );
}

export function PinSheet({
  pin,
  circle,
  circleTrips,
  userId,
  onClose,
  onChange,
  onDeleted,
  onOpenPin,
}: {
  pin: Pin;
  circle: Circle;
  circleTrips: Trip[];
  userId: string;
  onClose: () => void;
  onChange: () => Promise<void>;
  onDeleted: () => Promise<void>;
  onOpenPin: (pinId: string) => void;
}) {
  const visits = pin.visits ?? [];
  const [activeVisitId, setActiveVisitId] = useState(visits[0]?.id ?? null);
  const active = visits.find((visit) => visit.id === activeVisitId) ?? visits[0] ?? null;
  const trip = active?.trip ?? null;
  const [note, setNote] = useState(trip?.note ?? pin.note ?? "");
  const [ranges, setRanges] = useState<Ranges>(() => rangesFrom(trip));
  const [firstStart, setFirstStart] = useState("");
  const [firstEnd, setFirstEnd] = useState("");
  const [joinTripId, setJoinTripId] = useState("");
  const [caption, setCaption] = useState("");
  const [circlePins, setCirclePins] = useState<Pin[]>([]);
  const [addingPlace, setAddingPlace] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const wanted = pin.wishes?.some((wish) => wish.userId === userId);
  const stopSignature = trip?.stops.map((stop) => stop.id).join(",") ?? "";

  useEffect(() => {
    setRanges((current) => {
      const next = rangesFrom(trip);
      for (const [id, value] of Object.entries(next)) {
        if (current[id]) next[id] = current[id];
      }
      return next;
    });
  }, [trip?.id, stopSignature]);

  useEffect(() => {
    setNote(trip?.note ?? pin.note ?? "");
  }, [trip?.id, pin.id, pin.note, trip?.note]);

  useEffect(() => {
    void api.pins(circle.id).then(({ pins }) => setCirclePins(pins)).catch(() => undefined);
  }, [circle.id, visits.length]);

  const tripsToJoin = circleTrips.filter((candidate) => !candidate.stops.some((stop) => stop.pinId === pin.id));
  const placesToAdd = circlePins.filter((candidate) => !trip?.stops.some((stop) => stop.pinId === candidate.id));

  function selectVisit(visitId: string) {
    const visit = visits.find((item) => item.id === visitId);
    setActiveVisitId(visitId);
    setNote(visit?.trip?.note ?? "");
    setRanges(rangesFrom(visit?.trip));
    setError(null);
  }

  function focusCreated(next: Pin, previousIds: Set<string>) {
    const created = next.visits?.find((visit) => !previousIds.has(visit.id));
    if (!created) return;
    setActiveVisitId(created.id);
    setNote(created.trip?.note ?? "");
    setRanges(rangesFrom(created.trip));
    setFirstStart("");
    setFirstEnd("");
  }

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      await onChange();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save that");
    } finally {
      setBusy(false);
    }
  }

  async function saveTrip() {
    if (!trip) return;
    for (const stop of trip.stops) {
      const range = ranges[stop.id];
      if (range?.start && range.end && range.end < range.start) {
        setError(`The end date for ${stop.placeName} is before the start date`);
        return;
      }
    }
    await run(async () => {
      await Promise.all(
        trip.stops.map((stop) =>
          api.updateVisit(stop.id, {
            startDate: ranges[stop.id]?.start || null,
            endDate: ranges[stop.id]?.end || null,
          }),
        ),
      );
      await api.updateTrip(trip.id, { note });
    });
  }

  return (
    <aside
      className="sheet"
      style={{
        position: "absolute",
        top: 16,
        right: 16,
        width: "min(420px, calc(100% - 32px))",
        maxHeight: "calc(100vh - 32px)",
        overflow: "auto",
        padding: "1.2rem 1.2rem 1.4rem",
        borderRadius: 22,
        zIndex: 4,
        display: "grid",
        gap: "0.85rem",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
        <div>
          <p className="sans" style={{ margin: 0, letterSpacing: "0.12em", fontSize: 11, color: "var(--ink-soft)" }}>
            {pin.status === "visited" ? "VISITED" : "WISHLIST"}
            {pin.countryCode ? ` · ${pin.countryCode}` : ""}
          </p>
          <h2 style={{ margin: "0.2rem 0 0", fontSize: "1.8rem" }}>{pin.placeName}</h2>
        </div>
        <button className="ui-btn ghost sans" style={{ padding: "0.3rem 0.7rem", height: 36 }} onClick={onClose}>
          Close
        </button>
      </div>

      {visits.length === 0 && (
        <>
          <p className="sans" style={{ margin: 0, color: "var(--ink-soft)" }}>
            {pin.wishes?.length
              ? `${pin.wishes.map((wish) => wish.name).join(", ")} want to go.`
              : "No one has said they want to go yet."}
          </p>
          <div className="sans" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            <label className="field">
              <span>From</span>
              <input type="date" value={firstStart} onChange={(event) => setFirstStart(event.target.value)} />
            </label>
            <label className="field">
              <span>Until</span>
              <input type="date" value={firstEnd} onChange={(event) => setFirstEnd(event.target.value)} />
            </label>
          </div>
          <div className="sans" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button className="ui-btn ghost" disabled={busy} onClick={() => void run(() => api.toggleWish(pin.id).then(() => undefined))}>
              {wanted ? "I no longer want this" : "I want to go"}
            </button>
            <button
              className="ui-btn terra"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const previous = new Set(visits.map((visit) => visit.id));
                  const { pin: next } = await api.visitPin(pin.id, {
                    note: note || undefined,
                    startDate: firstStart || undefined,
                    endDate: firstEnd || undefined,
                    travelerIds: [userId],
                  });
                  focusCreated(next, previous);
                })
              }
            >
              We went
            </button>
          </div>
        </>
      )}

      {visits.length > 0 && (
        <section className="sans" style={{ display: "grid", gap: 8 }}>
          <p style={{ margin: 0, letterSpacing: "0.1em", fontSize: 11 }}>VISITS TO THIS PLACE</p>
          {visits.map((visit) => (
            <button
              key={visit.id}
              type="button"
              className={visit.id === active?.id ? "ui-btn" : "ui-btn ghost"}
              style={{ justifyContent: "space-between" }}
              onClick={() => selectVisit(visit.id)}
            >
              <span>{formatRange(visit.startDate, visit.endDate)}</span>
              <span style={{ fontWeight: 400 }}>{visit.trip ? tripLabel(visit.trip) : "Trip"}</span>
            </button>
          ))}
          <button
            className="ui-btn ghost"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const previous = new Set(visits.map((visit) => visit.id));
                const { pin: next } = await api.visitPin(pin.id, { travelerIds: [userId] });
                focusCreated(next, previous);
              })
            }
          >
            We went again
          </button>
        </section>
      )}

      {tripsToJoin.length > 0 && (
        <div className="sans" style={{ display: "grid", gap: 8 }}>
          <label className="field">
            <span>{visits.length ? "Add this place to another trip" : "Or add it to a trip you already have"}</span>
            <select value={joinTripId} onChange={(event) => setJoinTripId(event.target.value)}>
              <option value="">Choose a trip</option>
              {tripsToJoin.map((candidate) => (
                <option key={candidate.id} value={candidate.id}>
                  {tripLabel(candidate)}
                </option>
              ))}
            </select>
          </label>
          <button
            className="ui-btn ghost"
            disabled={busy || !joinTripId}
            onClick={() =>
              void run(async () => {
                const previous = new Set(visits.map((visit) => visit.id));
                await api.addStop(joinTripId, {
                  pinId: pin.id,
                  ...(visits.length
                    ? {}
                    : {
                        startDate: firstStart || undefined,
                        endDate: firstEnd || undefined,
                      }),
                });
                const { pin: next } = await api.pin(pin.id);
                focusCreated(next, previous);
                setJoinTripId("");
              })
            }
          >
            Add to that trip
          </button>
        </div>
      )}

      {trip && (
        <section style={{ display: "grid", gap: "0.7rem" }}>
          <h3 style={{ margin: 0 }}>This trip</h3>
          <p className="sans" style={{ margin: 0, color: "var(--ink-soft)", fontSize: 14 }}>
            Dates stay on each place, so the same pin can be part of more than one trip.
          </p>
          <div style={{ display: "grid", gap: 10 }}>
            {trip.stops.map((stop) => {
              const here = stop.pinId === pin.id;
              return (
                <div key={stop.id} style={{ display: "grid", gap: 6 }}>
                  <div className="sans" style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                    <button
                      type="button"
                      onClick={() => onOpenPin(stop.pinId)}
                      style={{
                        background: "transparent",
                        border: 0,
                        padding: 0,
                        fontWeight: here ? 700 : 500,
                        textAlign: "left",
                      }}
                    >
                      {stop.placeName}
                      {here ? " · this pin" : ""}
                    </button>
                    <button
                      type="button"
                      className="ui-btn ghost sans"
                      style={{ padding: "0.2rem 0.55rem" }}
                      disabled={busy}
                      onClick={() => {
                        const message =
                          trip.stops.length === 1
                            ? `Remove ${stop.placeName} from this trip? That deletes the trip.`
                            : `Remove ${stop.placeName} from this trip?`;
                        if (!confirm(message)) return;
                        void run(() => api.removeStop(trip.id, stop.pinId).then(() => undefined));
                      }}
                    >
                      Remove
                    </button>
                  </div>
                  <div className="sans" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                    <label className="field">
                      <span>From</span>
                      <input
                        type="date"
                        value={ranges[stop.id]?.start ?? ""}
                        onChange={(event) =>
                          setRanges((current) => ({
                            ...current,
                            [stop.id]: { start: event.target.value, end: current[stop.id]?.end ?? "" },
                          }))
                        }
                      />
                    </label>
                    <label className="field">
                      <span>Until</span>
                      <input
                        type="date"
                        value={ranges[stop.id]?.end ?? ""}
                        onChange={(event) =>
                          setRanges((current) => ({
                            ...current,
                            [stop.id]: { start: current[stop.id]?.start ?? "", end: event.target.value },
                          }))
                        }
                      />
                    </label>
                  </div>
                </div>
              );
            })}
          </div>
          <button className="ui-btn ghost sans" type="button" onClick={() => setAddingPlace((open) => !open)}>
            {addingPlace ? "Hide places" : "Add a place"}
          </button>
          {addingPlace && (
            <div className="sans" style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {placesToAdd.length === 0 && (
                <p style={{ margin: 0, color: "var(--ink-soft)" }}>Every pin in this circle is already on the trip.</p>
              )}
              {placesToAdd.map((candidate) => (
                <button
                  key={candidate.id}
                  type="button"
                  className="ui-btn ghost"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      await api.addStop(trip.id, { pinId: candidate.id });
                      setAddingPlace(false);
                    })
                  }
                >
                  {candidate.placeName}
                </button>
              ))}
            </div>
          )}

          <p className="sans" style={{ margin: 0, color: "var(--ink-soft)", fontSize: 14 }}>
            Who went:{" "}
            {trip.travelers.length ? trip.travelers.map((traveler) => traveler.name).join(", ") : "No one marked yet."}
          </p>
          <div className="sans" style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {circle.members.map((member) => {
              const here = trip.travelers.some((traveler) => traveler.userId === member.userId);
              return (
                <button
                  key={member.userId}
                  className={here ? "ui-btn" : "ui-btn ghost"}
                  style={{ padding: "0.3rem 0.7rem" }}
                  disabled={busy}
                  onClick={() => {
                    const travelerIds = here
                      ? trip.travelers.filter((traveler) => traveler.userId !== member.userId).map((traveler) => traveler.userId)
                      : [...trip.travelers.map((traveler) => traveler.userId), member.userId];
                    void run(() => api.updateTrip(trip.id, { travelerIds }).then(() => undefined));
                  }}
                >
                  {member.name}
                </button>
              );
            })}
          </div>
          <label className="field sans">
            <span>A short note</span>
            <textarea rows={4} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Best bit?" />
          </label>
          <button className="ui-btn ghost sans" disabled={busy} onClick={() => void saveTrip()}>
            Save the page
          </button>

          {trip.photos[0] && (
            <img
              src={trip.coverUrl ?? trip.photos[0].url}
              alt=""
              style={{ width: "100%", borderRadius: 16, aspectRatio: "4 / 3", objectFit: "cover" }}
            />
          )}
          <div style={{ display: "flex", gap: 8, overflowX: "auto" }}>
            {trip.photos.map((photo) => (
              <figure key={photo.id} style={{ margin: 0, minWidth: 92 }}>
                <img
                  src={photo.url}
                  alt={photo.caption ?? ""}
                  style={{ width: 92, height: 92, objectFit: "cover", borderRadius: 10, background: "var(--paper)" }}
                />
                {photo.caption && (
                  <figcaption className="sans" style={{ fontSize: 11, color: "var(--ink-soft)" }}>
                    {photo.caption}
                  </figcaption>
                )}
              </figure>
            ))}
          </div>
          <label className="field sans">
            <span>Add a photo</span>
            <input
              type="file"
              accept="image/*"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (!file) return;
                void run(async () => {
                  await api.uploadPhoto(trip.id, file, caption || undefined);
                  setCaption("");
                });
              }}
            />
          </label>
          <label className="field sans">
            <span>Caption for the next photo</span>
            <input value={caption} onChange={(event) => setCaption(event.target.value)} />
          </label>
        </section>
      )}

      {error && (
        <p className="sans" style={{ color: "var(--terracotta-deep)", margin: 0 }}>
          {error}
        </p>
      )}

      <button
        className="ui-btn ghost sans"
        disabled={busy}
        onClick={() => {
          if (!confirm("Remove this pin from the map?")) return;
          setBusy(true);
          setError(null);
          void api
            .deletePin(pin.id)
            .then(() => onDeleted())
            .catch((err) => setError(err instanceof Error ? err.message : "Could not remove that pin"))
            .finally(() => setBusy(false));
        }}
      >
        Remove pin
      </button>
    </aside>
  );
}
