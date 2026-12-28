// The site itself, opened in a stand-in for a phone's browser (jsdom) and talking to a real server. It has no
// layout and no animation: it shows that every press does what it says, not how it looks.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { JSDOM, VirtualConsole } from "jsdom";
import { closet, type Browser } from "./helpers.ts";

export const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
export class Phone {
  /** What went wrong in the page by itself; a test expects none. */
  problems: string[] = [];
  asked: string[] = [];
  private waiting = 0;
  /** Before a question reaches the server: a wait, or a refusal in its place. */
  onTheWay: (method: string, url: string) => Promise<number | void> = async () => undefined;
  dom!: JSDOM;
  private who: Browser;
  constructor(who: Browser) { this.who = who; }
  get doc() { return this.dom.window.document; }
  get text() { return this.doc.body.textContent!.replace(/\s+/g, " "); }
  $ = <T extends Element = HTMLElement>(s: string) => this.doc.querySelector<T>(s);
  $$ = <T extends Element = HTMLElement>(s: string) => [...this.doc.querySelectorAll<T>(s)];
  async open(path = "/") {
    this.dom?.window.close();
    const html = (await (await this.who.fetch("GET", path)).text()).replace(/<script type="module"[^>]*><\/script>/, "").replace(/<link rel="stylesheet"[^>]*>/g, ""), vc = new VirtualConsole();
    vc.on("jsdomError", (e) => { if (!/Not implemented/.test(e.message)) this.problems.push(`${e.message} ${(e as { detail?: Error }).detail?.stack ?? ""}`); });
    this.dom = new JSDOM(html, { url: this.who.base + path, runScripts: "outside-only", pretendToBeVisual: true, virtualConsole: vc });
    const w = this.dom.window as unknown as Record<string, any>;
    w.matchMedia = () => ({ matches: true, addEventListener() {} }); // "reduce motion": every animation ends at once
    w.scrollTo = () => {};
    for (const m of ["scrollTo", "scrollBy", "scrollIntoView", "setPointerCapture"]) w.Element.prototype[m] = function () {};
    Object.defineProperty(w.HTMLElement.prototype, "inert", { configurable: true, get(this: Element) { return this.hasAttribute("inert"); }, set(this: Element, v: boolean) { this.toggleAttribute("inert", v); } });
    w.URL.createObjectURL = () => "blob:photo"; w.URL.revokeObjectURL = () => {};
    w.CSS = { escape: (s: string) => s.replace(/["\\]/g, "\\$&") };
    w.Image = class { onload?: () => void; width = 600; height = 800; set src(_v: string) { setTimeout(() => this.onload?.(), 0); } };
    w.HTMLCanvasElement.prototype.getContext = () => null;
    w.AbortSignal = AbortSignal;
    w.addEventListener("unhandledrejection", (e: { reason: Error }) => this.problems.push(String(e.reason?.stack ?? e.reason)));
    w.fetch = async (url: string, o: { method: string; headers: Record<string, string>; body?: unknown }) => {
      this.asked.push(`${o.method} ${url}`); this.waiting++;
      try {
        const refused = await this.onTheWay(o.method, url);
        if (refused) return Response.json({ detail: "הבדיקה סירבה" }, { status: refused });
        const body = o.body && typeof o.body !== "string" ? new Uint8Array(await new Promise<ArrayBuffer>((ok) => { const r = new w.FileReader(); r.onload = () => ok(r.result as ArrayBuffer); r.readAsArrayBuffer(o.body); })) : o.body;
        return await this.who.fetch(o.method, url, body, o.headers);
      } finally { this.waiting--; }
    };
    w.eval(`(async()=>{${readFileSync(fileURLToPath(new URL("../dist/public/site.js", import.meta.url)), "utf8")}})()`);
    await this.settle();
    return this;
  }
  /** Waits until every question the page asked was answered, and nothing new was asked after `ms`. */
  async settle(ms = 12): Promise<void> { let n = -1; while (n !== this.asked.length || this.waiting) { n = this.asked.length; await wait(ms); } }
  async tap(s: string | Element) {
    const b = typeof s === "string" ? this.$(s) : s;
    if (!b) throw new Error(`nothing to press: ${s}`);
    if ((b as HTMLButtonElement).disabled) throw new Error(`cannot be pressed: ${b.outerHTML.slice(0, 120)}`);
    if (b.closest("[inert]")) throw new Error(`behind an open window: ${b.outerHTML.slice(0, 120)}`);
    (b as HTMLElement).click();
    await this.settle();
  }
  /** Presses and does not wait, as a quick finger does. */
  press(s: string) { const b = this.$<HTMLButtonElement>(s); if (!b || b.disabled) throw new Error(`cannot be pressed: ${s}`); b.click(); }
  /** The page was in the background, and time went by. */
  async comeBack(minutes: number) { const w = this.dom.window as unknown as { Date: DateConstructor }, now = w.Date.now.bind(w.Date); w.Date.now = () => now() + minutes * 60_000; this.doc.dispatchEvent(new this.dom.window.Event("visibilitychange")); await this.settle(); }
  async type(s: string, v: string, event = "input") { const i = this.$<HTMLInputElement>(s); if (!i) throw new Error(`no field: ${s}`); i.value = v; i.dispatchEvent(new this.dom.window.Event(event, { bubbles: true })); await this.settle(); }
  async submit(s: string, button = "button") { const f = this.$<HTMLFormElement>(s)!; f.requestSubmit(f.querySelector<HTMLButtonElement>(button)!); await this.settle(); }
  /** Chooses a photo, as the phone's camera or gallery would give it. */
  async give(photo: Uint8Array) {
    const w = this.dom.window, p = this.$<HTMLInputElement>("#pick")!, file = new w.File([photo as BlobPart], "photo.jpg", { type: "image/jpeg" });
    Object.defineProperty(p, "files", { configurable: true, value: [file] });
    p.dispatchEvent(new w.Event("change"));
    await this.settle();
  }
  close() { this.dom.window.close(); }
}

/** A closet with two tops, two bottoms and shoes, and a set that is chosen. */
export async function full(o: Parameters<typeof closet>[0] = {}) {
  const s = await closet(o), a = (d: object) => s.add({ styles: ["casual"], ...d });
  const g = { white: await a({ name: "לבנה" }), black: await a({ name: "שחורה", colors: ["black"] }), jeans: await a({ type: "bottom", subtype: "jeans", colors: ["denim"], name: "ג'ינס" }), beige: await a({ type: "bottom", colors: ["beige"], name: "בז'" }), shoes: await a({ type: "shoes", name: "נעליים" }) };
  await s.owner.ok("PUT", "/choice", { top: g.white.id, bottom: g.jeans.id, shoes: g.shoes.id });
  const now = async () => s.owner.ok("GET", "/closet");
  return { ...s, g, now };
}
export const onScreen = (p: Phone) => Object.fromEntries(p.$$<HTMLImageElement>("#sl .g").map((x) => [x.dataset.s, /photos\/\w+\/(\w{12})-/.exec(x.querySelector("img")!.getAttribute("src")!)![1]]));
