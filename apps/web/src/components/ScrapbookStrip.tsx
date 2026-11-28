"use client";

import { tripLabel, tripSpan } from "@/lib/trips";
import type { Trip } from "@/lib/types";

export function ScrapbookStrip({ trips, onOpenPin }: { trips: Trip[]; onOpenPin: (pinId: string) => void }) {
  return (
    <aside
      className="sheet"
      style={{
        position: "absolute",
        left: 16,
        right: 16,
        bottom: 16,
        padding: "1rem",
        borderRadius: 20,
        zIndex: 3,
        maxHeight: 320,
        overflow: "auto",
      }}
    >
      <p className="sans" style={{ margin: "0 0 0.6rem", letterSpacing: "0.12em", fontSize: 11 }}>
        THIS YEAR · THE JOURNAL
      </p>
      {trips.length === 0 ? (
        <p style={{ margin: 0, color: "var(--ink-soft)" }}>
          Trips collect here. A trip can take in more than one place.
        </p>
      ) : (
        <div style={{ display: "flex", gap: 12, overflowX: "auto" }}>
          {trips.map((trip) => (
            <article
              key={trip.id}
              style={{
                minWidth: 220,
                background: "var(--paper)",
                border: "1px solid var(--rule)",
                borderRadius: 16,
                overflow: "hidden",
                textAlign: "left",
              }}
            >
              <button
                type="button"
                onClick={() => {
                  const first = trip.stops[0];
                  if (first) onOpenPin(first.pinId);
                }}
                style={{ display: "block", width: "100%", background: "transparent", border: 0, padding: 0, textAlign: "left" }}
              >
                <div
                  style={{
                    height: 110,
                    background: trip.coverUrl
                      ? `center / cover url(${trip.coverUrl})`
                      : "linear-gradient(135deg, #d8ccb8, #c45c3e33)",
                  }}
                />
                <div style={{ padding: "0.65rem 0.75rem 0.35rem" }}>
                  <strong>{tripLabel(trip)}</strong>
                  <div className="sans" style={{ fontSize: 12, color: "var(--ink-soft)" }}>
                    {tripSpan(trip)} · {trip.stops.length === 1 ? "1 place" : `${trip.stops.length} places`} ·{" "}
                    {trip.photos.length} photos
                  </div>
                </div>
              </button>
              <div className="sans" style={{ display: "flex", gap: 6, flexWrap: "wrap", padding: "0 0.75rem 0.75rem" }}>
                {trip.stops.map((stop) => (
                  <button
                    key={stop.id}
                    type="button"
                    onClick={() => onOpenPin(stop.pinId)}
                    style={{
                      border: "1px solid var(--rule)",
                      background: "transparent",
                      borderRadius: 999,
                      padding: "0.15rem 0.5rem",
                      fontSize: 12,
                    }}
                  >
                    {stop.placeName}
                  </button>
                ))}
              </div>
            </article>
          ))}
        </div>
      )}
    </aside>
  );
}
