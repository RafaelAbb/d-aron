// One-time links for a photo that an agent cannot pass by itself: the agent sends the details, and the photo comes
// through the link, from the person's phone or from the agent's own machine. A link is for one garment that still
// waits, for one photo and for half an hour, and it ends with its agent's permission. It is kept in memory only.
import { secret, sha } from "./kit/db.ts";
import { Refused } from "./kit/accounts.ts";

/** `key`: the agent's key that asked for it. */
export interface Upload { space: string; garment: string; name: string; key: string; person: string }
const MINUTES = 30, MOST = 50;

/** `alive`: whether what gave the link still may. */
export function uploadLinks(alive: (u: Upload) => boolean) {
  const links = new Map<string, Upload & { until: number; busy: boolean }>();
  const find = (token: string) => { const l = links.get(sha(token)); return l && l.until > Date.now() && alive(l) ? l : null; };
  return {
    make(u: Upload): { token: string; minutes: number } {
      for (const [k, l] of links) if (l.until <= Date.now() || l.garment === u.garment) links.delete(k); // a new link ends the garment's earlier one
      const mine = [...links].filter(([, l]) => l.space === u.space); // each closet has its own room for links
      if (mine.length >= MOST) links.delete(mine[0]![0]);
      const token = secret("up_");
      links.set(sha(token), { ...u, until: Date.now() + MINUTES * 60_000, busy: false });
      return { token, minutes: MINUTES };
    },
    find,
    /** Runs `fn` with the link's garment. The link ends when it worked; a photo that was refused may be sent again. */
    async use<T>(token: string, fn: (u: Upload) => Promise<T>): Promise<T> {
      const l = find(token);
      if (!l) throw new Refused("הקישור כבר לא בתוקף", 404);
      if (l.busy) throw new Refused("כבר נשלחת תמונה בקישור הזה", 409);
      l.busy = true;
      try { const r = await fn(l); links.delete(sha(token)); return r; } finally { l.busy = false; }
    },
  };
}
export type UploadLinks = ReturnType<typeof uploadLinks>;
