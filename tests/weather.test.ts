import { describe, expect, it } from "vitest";
import { weatherSource } from "../src/server/closet/weather.ts";

const CITY = { results: [{ name: "חיפה", latitude: 32.81841, longitude: 34.9885, country: "ישראל", admin1: "מחוז חיפה" }] };
const times = Array.from({ length: 24 }, (_, h) => `2027-03-10T${String(h).padStart(2, "0")}:00`);
const DAY = { hourly: { time: times, temperature_2m: times.map((_, h) => (h < 6 ? 1.2 : 10 + h / 2)), precipitation_probability: times.map((_, h) => (h === 15 ? 72 : null)) } };
const fake = (o: { city?: unknown; day?: unknown; fail?: boolean } = {}) => { const asked: string[] = []; return { asked, get: async (url: string) => { asked.push(url); if (o.fail) throw new Error("no network"); return { ok: true, status: 200, json: async () => (url.includes("geocoding") ? o.city ?? CITY : o.day ?? DAY) }; } }; };

describe("the forecast", () => {
  it("is of the hours that people are outside, in whole degrees, with the highest chance of rain", async () => {
    const w = await weatherSource({ on: true, get: fake().get }).today("חיפה");
    expect(w).toMatchObject({ city: "חיפה", country: "ישראל", date: "2027-03-10", min: 13, max: 21, rain: 72 });
    expect([w!.hours[0]!.hour, w!.hours.at(-1)!.hour]).toEqual([6, 22]);
  });
  it("sends only the city's name and about where it is, and asks once in half an hour", async () => {
    const f = fake(), s = weatherSource({ on: true, get: f.get });
    await s.today("חיפה"); await s.today("חיפה");
    expect(f.asked).toHaveLength(2);
    expect(new URL(f.asked[1]!).searchParams.get("latitude")).toBe("32.82");
  });
  it("is nothing, and not a guess, when the service fails, the city is unknown or the answer is odd", async () => {
    for (const o of [{ fail: true }, { city: {} }, { day: {} }, { day: { hourly: { time: [], temperature_2m: [] } } }]) expect(await weatherSource({ on: true, get: fake(o).get }).today("חיפה")).toBeNull();
    const f = fake();
    expect(await weatherSource({ on: false, get: f.get }).today("חיפה")).toBeNull();
    expect(f.asked).toEqual([]);
  });
});
