import { api } from "@/lib/api";
import { useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { Image, Pressable, ScrollView, Text, TextInput, View } from "react-native";

type Stop = {
  id: string;
  pinId: string;
  placeName: string;
  startDate?: string | null;
  endDate?: string | null;
};

type Visit = {
  id: string;
  startDate?: string | null;
  endDate?: string | null;
  trip?: {
    id: string;
    note?: string | null;
    photos: Array<{ id: string; url: string; caption?: string | null }>;
    stops: Stop[];
  } | null;
};

type Pin = {
  id: string;
  placeName: string;
  status: "wishlist" | "visited";
  note?: string | null;
  wishes?: { name: string }[];
  visits?: Visit[];
};

function formatRange(start?: string | null, end?: string | null) {
  if (!start && !end) return "Dates not set";
  if (start && end && start !== end) return `${start} – ${end}`;
  return start || end || "Dates not set";
}

export default function PinScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [pin, setPin] = useState<Pin | null>(null);
  const [visitId, setVisitId] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");

  function showVisit(next: Pin, visit: Visit | undefined) {
    setPin(next);
    setVisitId(visit?.id ?? null);
    setNote(visit?.trip?.note ?? next.note ?? "");
    setStartDate(visit?.startDate ?? "");
    setEndDate(visit?.endDate ?? "");
  }

  async function load() {
    const { pin: next } = await api<{ pin: Pin }>(`/api/pins/${id}`);
    const visit = next.visits?.find((item) => item.id === visitId) ?? next.visits?.[0];
    showVisit(next, visit);
  }

  async function recordVisit(body: Record<string, unknown>) {
    if (!pin) return;
    const previous = new Set((pin.visits ?? []).map((visit) => visit.id));
    const { pin: next } = await api<{ pin: Pin }>(`/api/pins/${pin.id}/visit`, {
      method: "POST",
      body: JSON.stringify(body),
    });
    const created = next.visits?.find((visit) => !previous.has(visit.id)) ?? next.visits?.[0];
    showVisit(next, created);
  }

  useEffect(() => {
    void load().catch(() => undefined);
  }, [id]);

  if (!pin) {
    return (
      <View style={{ flex: 1, justifyContent: "center", padding: 24 }}>
        <Text>Opening this place…</Text>
      </View>
    );
  }

  const visits = pin.visits ?? [];
  const active = visits.find((visit) => visit.id === visitId) ?? visits[0];
  const trip = active?.trip;

  return (
    <ScrollView contentContainerStyle={{ padding: 20, gap: 12 }}>
      <Text style={{ letterSpacing: 1.4, fontSize: 12, color: "#5c5144" }}>{pin.status.toUpperCase()}</Text>
      <Text style={{ fontSize: 32 }}>{pin.placeName}</Text>
      {visits.length === 0 && (
        <Pressable
          onPress={() => void recordVisit({ note })}
          style={{ backgroundColor: "#c45c3e", padding: 12, borderRadius: 999 }}
        >
          <Text style={{ color: "#fbf7f0", textAlign: "center" }}>We went</Text>
        </Pressable>
      )}
      {visits.length > 0 && (
        <Pressable
          onPress={() => void recordVisit({})}
          style={{ padding: 12, borderRadius: 999, borderWidth: 1, borderColor: "#d8ccb8" }}
        >
          <Text style={{ textAlign: "center" }}>We went again</Text>
        </Pressable>
      )}
      {visits.map((visit) => (
        <Pressable
          key={visit.id}
          onPress={() => {
            setVisitId(visit.id);
            setNote(visit.trip?.note ?? "");
            setStartDate(visit.startDate ?? "");
            setEndDate(visit.endDate ?? "");
          }}
        >
          <Text style={{ fontWeight: visit.id === active?.id ? "700" : "400" }}>
            {formatRange(visit.startDate, visit.endDate)}
            {visit.trip?.stops?.length
              ? ` · ${visit.trip.stops.map((stop) => stop.placeName).join(", ")}`
              : ""}
          </Text>
        </Pressable>
      ))}
      {active && trip && (
        <>
          <TextInput
            value={startDate}
            onChangeText={setStartDate}
            placeholder="From (YYYY-MM-DD)"
            style={{ borderWidth: 1, borderColor: "#d8ccb8", borderRadius: 12, padding: 12, backgroundColor: "#fbf7f0" }}
          />
          <TextInput
            value={endDate}
            onChangeText={setEndDate}
            placeholder="Until (YYYY-MM-DD)"
            style={{ borderWidth: 1, borderColor: "#d8ccb8", borderRadius: 12, padding: 12, backgroundColor: "#fbf7f0" }}
          />
          <TextInput
            value={note}
            onChangeText={setNote}
            placeholder="Best bit?"
            multiline
            style={{ minHeight: 100, borderWidth: 1, borderColor: "#d8ccb8", borderRadius: 12, padding: 12, backgroundColor: "#fbf7f0" }}
          />
          <Pressable
            onPress={() =>
              void Promise.all([
                api(`/api/pin-visits/${active.id}`, {
                  method: "PATCH",
                  body: JSON.stringify({ startDate: startDate || null, endDate: endDate || null }),
                }),
                api(`/api/trips/${trip.id}`, { method: "PATCH", body: JSON.stringify({ note }) }),
              ]).then(load)
            }
          >
            <Text>Save the page</Text>
          </Pressable>
          {trip.stops.map((stop) => (
            <Text key={stop.id}>
              {stop.placeName} · {formatRange(stop.startDate, stop.endDate)}
            </Text>
          ))}
          {trip.photos.map((photo) => (
            <View key={photo.id}>
              <Image
                source={{ uri: photo.url.startsWith("http") ? photo.url : undefined }}
                style={{ width: "100%", height: 220, borderRadius: 16, backgroundColor: "#ebe3d4" }}
              />
              {photo.caption && <Text>{photo.caption}</Text>}
            </View>
          ))}
        </>
      )}
    </ScrollView>
  );
}
