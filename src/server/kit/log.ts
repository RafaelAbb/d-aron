// The server's own log lines: what happened and to which id, never names, addresses, titles or amounts.
let write = (s: string) => { process.stdout.write(`${s}\n`); };
export const log = (s: string) => write(s);
export const setLog = (fn: (s: string) => void) => { write = fn; };

/** What went wrong and where in the code, without the message: a message can hold what people typed. */
export function kind(e: unknown): string {
  if (!(e instanceof Error)) return typeof e;
  const at = (e.stack ?? "").split("\n").filter((l) => /^\s+at /.test(l)).slice(0, 4).map((l) => l.trim().replace(/\(?(?:file:\/\/)?\/[^):]*\/([^/):]+)/g, "($1"));
  return [`${e.name}${(e as { code?: unknown }).code ? ` ${String((e as { code?: unknown }).code)}` : ""}`, ...at].join(" ");
}
