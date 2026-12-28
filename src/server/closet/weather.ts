// Today's forecast for a city, from Open-Meteo: no account, and only the city's place is sent. It is read when it is
// needed and kept in memory for half an hour; nothing about the weather is stored.
import { kind, log } from "../kit/log.ts";
import type { Weather } from "../../core/words.ts";

type Get = (url: string, init: { signal: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;
export interface City { name: string; country: string; region: string; lat: number; lon: number }
const KEEP = 30 * 60_000, MOST = 200;
class NoCity extends Error {}
/** The hours that people are outside. */
const FROM = 6, TO = 22;

export function weatherSource(o: { on: boolean; get?: Get }) {
  const get = o.get ?? (fetch as unknown as Get);
  /** After the service failed it is left alone for a minute, so that no page waits for it again. */
  let quiet = 0;
  const kept = new Map<string, { at: number; value: unknown }>();
  const json = async (url: string): Promise<Record<string, unknown>> => { const r = await get(url, { signal: AbortSignal.timeout(6000) }); if (!r.ok) throw new Error(`answered ${r.status}`); return (await r.json()) as Record<string, unknown>; };
  const cached = async <T>(key: string, ms: number, make: () => Promise<T>): Promise<T> => {
    const e = kept.get(key);
    if (e && Date.now() - e.at < ms) return e.value as T;
    const value = await make();
    if (kept.size >= MOST) kept.delete(kept.keys().next().value!);
    kept.set(key, { at: Date.now(), value });
    return value;
  };
  /** The places with this name, the most known first. Throws when the service does not answer. */
  const cities = (name: string): Promise<City[]> => cached(`city ${name.trim()}`, 24 * 3_600_000, async () => {
    if (!o.on) return [];
    const r = await json(`https://geocoding-api.open-meteo.com/v1/search?${new URLSearchParams({ name: name.trim().slice(0, 60), count: "8", language: "he", format: "json" })}`);
    return ((r.results ?? []) as Record<string, unknown>[]).filter((c) => Number.isFinite(c.latitude) && Number.isFinite(c.longitude)).map((c) => ({ name: String(c.name).slice(0, 60), country: String(c.country ?? "").slice(0, 60), region: String(c.admin1 ?? "").slice(0, 60), lat: Number(c.latitude), lon: Number(c.longitude) }));
  });
  /** Today there, or null when there is no forecast right now. */
  const today = async (city: string): Promise<Weather | null> => {
    if (!o.on || Date.now() < quiet) return null;
    try {
      return await cached(`day ${city} ${new Date().toISOString().slice(0, 13)}`, KEEP, async () => {
        const c = (await cities(city))[0];
        if (!c) throw new NoCity();
        const r = await json(`https://api.open-meteo.com/v1/forecast?${new URLSearchParams({ latitude: c.lat.toFixed(2), longitude: c.lon.toFixed(2), hourly: "temperature_2m,precipitation_probability,cloud_cover", forecast_days: "1", timezone: "auto" })}`);
        const h = r.hourly as { time: string[]; temperature_2m: (number | null)[]; precipitation_probability?: (number | null)[]; cloud_cover?: (number | null)[] };
        const hours = h.time.map((t, i) => ({ hour: Number(t.slice(11, 13)), temp: h.temperature_2m[i], rain: h.precipitation_probability?.[i] ?? 0, ...(typeof h.cloud_cover?.[i] === "number" ? { cloud: h.cloud_cover[i] } : {}) })).filter((x): x is Weather["hours"][number] => typeof x.temp === "number" && x.hour >= FROM && x.hour <= TO).map((x) => ({ ...x, temp: Math.round(x.temp) }));
        if (!hours.length) throw new Error("no hours");
        const t = hours.map((x) => x.temp);
        return { city, country: c.country, date: h.time[0]!.slice(0, 10), hours, min: Math.min(...t), max: Math.max(...t), rain: Math.max(...hours.map((x) => x.rain)) };
      });
    } catch (e) { if (!(e instanceof NoCity)) quiet = Date.now() + 60_000; log(`weather: no forecast now: ${kind(e)}`); return null; }
  };
  return { cities, today };
}
export type WeatherSource = ReturnType<typeof weatherSource>;
