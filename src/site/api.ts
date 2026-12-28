// The site talking to its server, with the session cookie. Every failure carries words a person can read.
export class ApiError extends Error { status: number; constructor(message: string, status: number) { super(message); this.status = status; } }

const KEY = "daron:closet";
/** Which closet is open, for someone who can see more than one. */
export const currentCloset = (): string => { try { return localStorage.getItem(KEY) ?? ""; } catch { return ""; } };
export const setCloset = (id: string) => { try { if (id) localStorage.setItem(KEY, id); else localStorage.removeItem(KEY); } catch { /* no storage */ } };

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
export async function api<T>(method: Method, path: string, body?: unknown): Promise<T> {
  const closet = currentCloset(), photo = body instanceof Blob;
  let r: Response;
  try {
    r = await fetch(`/api/v1${path}`, {
      method, credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(photo ? 300_000 : 30_000),
      headers: { ...(closet ? { "x-space": closet } : {}), ...(body === undefined ? {} : { "content-type": photo ? body.type : "application/json" }) },
      ...(body === undefined ? {} : { body: photo ? body : JSON.stringify(body) }),
    });
  } catch { throw new ApiError("אין חיבור לשרת כרגע. נסו שוב בעוד רגע", 0); }
  const data = (await r.json().catch(() => ({}))) as { detail?: string };
  // The session ended while the page was open: back to signing in, and then to the same place. The pages before the closet handle it themselves.
  if (r.status === 401 && !document.body.classList.contains("outside")) location.replace(`/sign-in${location.pathname === "/" ? "" : `?next=${encodeURIComponent(location.pathname)}`}`);
  if (!r.ok) throw new ApiError(data.detail ?? `השרת ענה ${r.status}`, r.status);
  return data as T;
}
/** Where to go after signing in: only an address of this site, and the whole of it, because a path that starts with two slashes leads elsewhere by itself. */
export const nextOf = (search: string, origin: string): string => { const n = new URLSearchParams(search).get("next") ?? "/"; if (!URL.canParse(n, origin)) return "/"; const u = new URL(n, origin); return u.origin === origin ? u.href : "/"; };
