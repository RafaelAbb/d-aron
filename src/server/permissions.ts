// What a person, and an agent of theirs, may do in a closet.
//   look    see the clothes as text and today's choice (anyone who was invited)
//   read    the rest of the text: instructions, weather, what was worn, and what goes with what (the owner)
//   edit    add and correct clothes, write the choice and what was worn
//   photos  receive pictures of clothes; for agents only, and off until the owner turns it on for each one
// People, keys and settings are never an agent's, whatever it holds.
import type { Level } from "./kit/access.ts";

export const SCOPES = ["look", "read", "edit", "photos"] as const;
export type Scope = (typeof SCOPES)[number];
export const LEVEL_SCOPES: Record<Level, readonly Scope[]> = { view: ["look"], edit: SCOPES, manage: SCOPES };
/** What an agent gets: all the text its person sees, and only what was turned on beyond it. */
export const agentScopes = (level: Level, o: { edit?: boolean; photos?: boolean }): Scope[] => (level === "view" ? ["look"] : ["look", "read", ...(o.edit ? ["edit" as const] : []), ...(o.photos ? ["photos" as const] : [])]);
