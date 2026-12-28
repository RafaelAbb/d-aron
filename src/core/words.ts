// The words of the closet, in one place: what is stored (short English keys, the same in the database, the API
// and the tools) and what a person reads in Hebrew.
export const TYPES = { top: "חולצה", bottom: "מכנסיים או חצאית", dress: "שמלה", outer: "ג'קט", shoes: "נעליים", hat: "כובע", bag: "תיק" } as const;
export type Type = keyof typeof TYPES;
export const SLOTS = Object.keys(TYPES) as Type[];

export const SUBTYPES: Record<Type, Record<string, string>> = {
  top: { shirt: "מכופתרת", tshirt: "טי שירט", sweater: "סוודר", turtleneck: "גולף", tank: "גופייה" },
  bottom: { jeans: "ג'ינס", tailored: "מחויטים", wide: "רחבים", skirt: "חצאית", shorts: "קצרים" },
  dress: { short: "קצרה", midi: "מידי", long: "ארוכה" },
  outer: { blazer: "בלייזר", jacket: "ג'קט", coat: "מעיל", cardigan: "קרדיגן" },
  shoes: { sneakers: "סניקרס", laceup: "שרוכים", boots: "מגפונים", sandals: "סנדלים", heels: "עקב" },
  hat: { cap: "קסקט", brimmed: "מגבעת", beanie: "צמר" },
  bag: { handbag: "תיק יד", crossbody: "תיק צד", tote: "תיק בד" },
};
/** Colours: the Hebrew name, how it is drawn, and where it stands in the matching rules (see match.ts). */
export const COLORS = {
  black: ["שחור", "#2b2c34"], white: ["לבן", "#f5f4f1"], grey: ["אפור", "#8e929d"], navy: ["כחול כהה", "#2c3a66"], beige: ["בז'", "#cdb592"], brown: ["חום", "#8d5130"], cream: ["שמנת", "#e4d8bf"], denim: ["ג'ינס", "#4d76a5"],
  lightblue: ["תכלת", "#a9cbe2"], blue: ["כחול", "#2f55d4"], turquoise: ["טורקיז", "#2fa7a5"], green: ["ירוק", "#1f4a3f"], yellow: ["צהוב", "#e2b23c"], orange: ["כתום", "#d9722e"], red: ["אדום", "#c02a45"], burgundy: ["בורדו", "#6d1a2c"],
  pink: ["ורוד", "#b0686f"], purple: ["סגול", "#7a5aa8"], gold: ["זהב", "#b8954a"], silver: ["כסף", "#b9bdc6"],
} as const;
export type Color = keyof typeof COLORS;
export const COLOR_KEYS = Object.keys(COLORS) as Color[];

export const PATTERNS = { plain: "חלק", stripes: "פסים", floral: "פרחים", checks: "משבצות", other: "אחרת" } as const;
export type Pattern = keyof typeof PATTERNS;
export const STYLES = { work: "עבודה", casual: "יומיומי", classic: "קלאסי", evening: "ערב", sport: "ספורט" } as const;
export type Style = keyof typeof STYLES;
export const CUTS = { slim: "צמוד", straight: "ישר", wide: "רחב" } as const;
export type Cut = keyof typeof CUTS;
export const STATES = { waiting: "מחכה לאישור", in: "בארון", wash: "בכביסה", out: "יצא מהארון" } as const;
export type State = keyof typeof STATES;

export interface Garment {
  id: string; name: string; type: Type; subtype: string; colors: Color[]; pattern: Pattern;
  /** 1 (hot day) to 5 (coldest day). */
  warmth: number;
  /** 1 (home, sport) to 5 (formal event). */
  dressiness: number;
  styles: Style[]; state: State; rain: boolean; cut: Cut | ""; note: string;
}
/** One garment id for each type; a type that is not in the set is left out. */
export type Outfit = Partial<Record<Type, string>>;
export const sameOutfit = (a: Outfit, b: Outfit) => SLOTS.every((s) => (a[s] ?? "") === (b[s] ?? ""));
export type Gaps = Record<Type, number>;
export const START_GAPS: Gaps = { top: 7, bottom: 0, dress: 7, outer: 0, shoes: 0, hat: 0, bag: 0 };

export interface Weather { city: string; country: string; date: string; hours: { hour: number; temp: number; rain: number }[]; min: number; max: number; /** The highest chance of rain in those hours, in percent. */ rain: number }
/** What the matching needs to know about a day. */
export type Day = Pick<Weather, "min" | "max" | "rain">;
/** What a person can say when there is no forecast. */
export const FEELS = { cold: { min: 7, max: 13, rain: 0 }, mild: { min: 16, max: 22, rain: 0 }, hot: { min: 25, max: 32, rain: 0 } } as const satisfies Record<string, Day>;
export type Feel = keyof typeof FEELS;

/** A name made of what is known, for a garment nobody named. */
export const autoName = (g: { type: Type; subtype?: string; colors: Color[] }): string =>
  `${(g.subtype && SUBTYPES[g.type][g.subtype]) || (g.type === "bottom" ? "חלק תחתון" : TYPES[g.type])}${g.colors.length ? `, ${g.colors.map((c) => COLORS[c][0]).join(" ו")}` : ""}`;

/** Whole days between two dates written YYYY-MM-DD. */
export const daysBetween = (from: string, to: string): number => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
