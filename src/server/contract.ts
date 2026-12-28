// The API's contract: what goes in and what comes out, once. Requests are checked against it, the OpenAPI
// description (/api/v1/openapi.json) is made from it, and the tests hold every answer to it.
import { z } from "zod";
import { COLOR_KEYS, CUTS, PATTERNS, SLOTS, STATES, STYLES, SUBTYPES } from "../core/words.ts";
import { LIMITS } from "./closet/closet.ts";

const keys = <T extends string>(o: Record<T, unknown>) => Object.keys(o) as [T, ...T[]];
/** Of the characters that have no shape of their own, only these are ordinary: a new line, and, one at a time, what holds an emoji or a Hebrew line together. */
const SEEN = /\r?\n|\ufe0f|(?<![\u200d-\u200f])[\u200e\u200f](?![\u200d-\u200f])|(?<![\u200d-\u200f])\u200d(?![\u200d-\u200f])/g;
const text = (max: number, min = 0) => z.string().max(max).refine((s) => !/\ufe0f{2}/.test(s) && !/[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2028\u2029]/u.test(s.replace(SEEN, "")), "characters that cannot be seen are not allowed").refine((s) => s.trim().length >= min, "must not be empty");
export const Id = z.string().regex(/^[a-f0-9]{12}$/).describe("an id as the closet gives it");
export const GarmentType = z.enum(SLOTS as [(typeof SLOTS)[number], ...(typeof SLOTS)[number][]]);
export const NamedColor = z.enum(COLOR_KEYS as [(typeof COLOR_KEYS)[number], ...(typeof COLOR_KEYS)[number][]]);
export const Color = z.union([NamedColor, z.templateLiteral(["#", z.string().regex(/^[0-9a-fA-F]{6}$/)])]).describe("a colour by name, or an exact one as #rrggbb. An exact one counts as the named colour it is closest to when clothes are filtered and matched");
export const Style = z.enum(keys(STYLES));
export const StateKey = z.enum(keys(STATES));
export const DateKey = z.iso.date();

const subtypes = SLOTS.map((s) => `${s}: ${Object.keys(SUBTYPES[s]).join(", ")}`).join("; ");
const fields = {
  name: text(60).describe("empty: made from the type and the colours"),
  type: GarmentType,
  subtype: z.string().max(20).describe(`one of the type's own, or empty. ${subtypes}`),
  colors: z.array(Color).min(1).max(4).describe("the main colour first"),
  pattern: z.enum(keys(PATTERNS)),
  warmth: z.number().int().min(1).max(5).describe("1: a hot day, 5: the coldest day"),
  dressiness: z.number().int().min(1).max(5).describe("1: home or sport, 5: a formal event"),
  styles: z.array(Style).max(5).describe("the styles it suits; empty when nobody said"),
  rain: z.boolean().describe("suits rain"),
  cut: z.enum([...keys(CUTS), ""]).describe("empty when nobody said"),
  note: text(200),
};
export const Details = z.strictObject({ ...fields, name: fields.name.default(""), subtype: fields.subtype.default(""), pattern: fields.pattern.default("plain"), styles: fields.styles.default([]), rain: fields.rain.default(false), cut: fields.cut.default(""), note: fields.note.default("") });
export const DetailsPatch = z.strictObject({ ...fields, state: z.enum(["in", "wash", "out"]).describe("in the closet, in the wash, or out of the closet") }).partial();

const Picture = z.object({ url: z.string().describe("opens only for the people of this closet"), width: z.number().int(), height: z.number().int() });
export const Garment = z.object({
  ...fields, id: Id, state: StateKey,
  photo: Picture.extend({ kind: z.enum(["original", "clean"]) }).nullable().describe("the photo that is shown"), original: Picture.nullable(), clean: Picture.nullable(),
  added: DateKey.nullable(), lastWorn: DateKey.nullable(), daysSinceWorn: z.number().int().nullable(),
}).meta({ id: "Garment" });

export const Outfit = z.strictObject(Object.fromEntries(SLOTS.map((s) => [s, Id.optional()])) as Record<(typeof SLOTS)[number], z.ZodOptional<typeof Id>>).meta({ id: "Outfit", description: "One garment id for each type. A type that is not in the set is left out." });
export const OutfitPatch = z.strictObject(Object.fromEntries(SLOTS.map((s) => [s, Id.nullable().optional()])) as Record<(typeof SLOTS)[number], z.ZodOptional<z.ZodNullable<typeof Id>>>);
const Gap = z.number().int().min(0).max(30);
export const Gaps = z.strictObject(Object.fromEntries(SLOTS.map((s) => [s, Gap])) as Record<(typeof SLOTS)[number], typeof Gap>).describe("for each type, how many days a worn garment is not offered again; 0: it doesn't matter");
const instructions = z.array(text(LIMITS.instruction, 1)).max(LIMITS.instructions).describe("instructions for agents, in the person's own words");
export const Preferences = z.object({ city: text(60, 2), instructions, gaps: Gaps }).meta({ id: "Preferences" });
export const PreferencesPatch = z.strictObject({ city: text(60, 2), instructions, gaps: Gaps.partial() }).partial();
export const Weather = z.object({ city: z.string(), country: z.string(), date: DateKey, hours: z.array(z.object({ hour: z.number().int(), temp: z.number(), rain: z.number(), cloud: z.number().optional() })), min: z.number(), max: z.number(), rain: z.number().describe("the highest chance of rain, in percent") }).meta({ id: "Weather" });
export const Worn = z.object({ date: DateKey, outfit: Outfit }).meta({ id: "Worn" });
const part = z.number().min(0).max(1);
export const Box = z.tuple([part, part, part, part]).describe("left, top, width and height, as parts of the photo");
export const Fix = z.strictObject({ turn: z.number().min(-45).max(45).optional().describe("degrees, clockwise"), crop: Box.optional() });
export const Alike = z.object({ id: Id, name: z.string() });

export const Problem = z.object({ type: z.string(), title: z.string(), status: z.number().int(), detail: z.string().describe("for a person to read"), errors: z.array(z.object({ pointer: z.string(), detail: z.string() })).optional().describe("which fields were wrong") }).meta({ id: "Problem", description: "RFC 9457" });
export const Level = z.enum(["view", "edit", "manage"]);
export const Ok = z.object({ ok: z.boolean() });
