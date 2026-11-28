import { addStopSchema, convertPinSchema, updateVisitSchema } from "@ithaka/shared";
import { describe, expect, it } from "vitest";
import { app } from "../app";

describe("Health Check", () => {
  it("should return healthy status", async () => {
    const res = await app.request("/api/health");
    expect(res.status).toBe(200);
    
    const data = await res.json();
    expect(data).toEqual({ ok: true, name: "ithaka" });
  });
});

describe("Auth Endpoints", () => {
  it("should reject unauthorized requests to protected routes", async () => {
    const res = await app.request("/api/circles");
    expect(res.status).toBe(401);
  });
  
  it("should handle auth routes", async () => {
    // Auth handler responds to any /api/auth/* route
    // Without database, we just verify it doesn't return 500
    const res = await app.request("/api/auth/session");
    expect([200, 401, 404]).toContain(res.status);
  });
});

describe("CORS Configuration", () => {
  it("should include CORS headers for allowed origins", async () => {
    const res = await app.request("/api/health", {
      headers: {
        Origin: "http://localhost:3000",
      },
    });
    
    expect(res.headers.get("access-control-allow-origin")).toBeTruthy();
  });
});

describe("Trip dates", () => {
  it("accepts a visit date range and a stop on an existing trip", () => {
    const visit = convertPinSchema.parse({
      startDate: "2024-06-01",
      endDate: "2024-06-03",
    });
    const again = convertPinSchema.parse({
      tripId: "trip_existing",
      startDate: "2025-09-01",
      endDate: "2025-09-04",
    });
    const stop = addStopSchema.parse({ pinId: "pin_porto", startDate: "2024-06-04", endDate: "2024-06-06" });

    expect(visit.endDate).toBe("2024-06-03");
    expect(again.tripId).toBe("trip_existing");
    expect(stop.pinId).toBe("pin_porto");
  });

  it("rejects a visit that ends before it starts", () => {
    const parsed = updateVisitSchema.safeParse({ startDate: "2024-06-08", endDate: "2024-06-01" });
    expect(parsed.success).toBe(false);
  });
});

describe("Error Handling", () => {
  it("should return 404 for non-existent routes", async () => {
    const res = await app.request("/api/nonexistent");
    expect(res.status).toBe(404);
  });
});
