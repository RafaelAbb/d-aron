// What the repository itself promises: nothing personal in it, and documents that say what the code does.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("..", import.meta.url)), SKIP = new Set(["node_modules", "dist", "model", "data", ".git"]);
const walk = (d: string): string[] => readdirSync(d).filter((n) => !SKIP.has(n) && !n.includes(".local.")).flatMap((n) => { const f = join(d, n); return statSync(f).isDirectory() ? walk(f) : [f]; });
const files = walk(root).map((f) => ({ name: relative(root, f), text: /\.(jpg|webp|png)$/.test(f) ? "" : readFileSync(f, "utf8") })), text = (n: string) => files.find((f) => f.name === n)!.text;

describe("the repository", () => {
  it("holds no email but example ones, no key, and no address of a running server", () => {
    for (const f of files.filter((x) => x.name !== "package-lock.json")) {
      for (const [mail] of f.text.matchAll(/[\w.+-]+@[\w-]+\.[a-z]{2,}/g)) expect(mail, f.name).toMatch(/@(example\.com|evil\.example)$/);
      expect(f.text, f.name).not.toMatch(/\bdar_[\w-]{30,}|\bsk-[\w-]{16,}|-----BEGIN [A-Z ]*PRIVATE KEY|\.up\.railway\.app|\.fly\.dev/);
    }
  });
  it("names no AI product in the site, the server, the skills or the documents", () => {
    for (const f of files.filter((x) => /^(src|skills|docs|README)/.test(x.name))) expect(f.text, f.name).not.toMatch(/claude|chatgpt|openai|gemini|copilot/i);
  });
  it("documents every setting, tool and command, and no other", () => {
    const names = (s: string, re: RegExp) => [...new Set([...s.matchAll(re)].map((m) => m[1]!))].sort();
    expect(names(text("docs/self-hosting.md"), /^\| `(DARON_\w+|DATA_DIR|PORT|HOST)`/gm)).toEqual(names(text("src/server/config.ts"), /env\.(\w+)/g));
    expect(names(text("docs/agents.md").split("## The tools")[1]!.split("\n\nA photo")[0]!, /`(\w+)`/g)).toEqual(names(text("src/server/mcp.ts"), /tool\("\w+", "(\w+)"/g));
    expect(names(text("docs/self-hosting.md").split("## Command line")[1]!.split("\n## ")[0]!, /`([a-z]+(?:-[a-z]+)*)(?: <[a-z]+>)?`(?=[ ,][^`]*(?:`[a-z]+` )?\|)/g)).toEqual(names(text("src/server/cli.ts"), /cmd === "([a-z-]+)"/g));
  });
  it("has no broken link between its files", () => {
    for (const f of files.filter((x) => x.name.endsWith(".md"))) for (const [, to] of f.text.matchAll(/\]\((?!https?:|#)([^)#\s]+)/g)) expect(existsSync(join(root, f.name, "..", to!)), `${f.name} → ${to}`).toBe(true);
  });
  it("installs only from the registry, and runs in the version it says", () => {
    const lock = JSON.parse(text("package-lock.json")) as { packages: Record<string, { resolved?: string }> };
    for (const [n, p] of Object.entries(lock.packages)) if (p.resolved) expect(p.resolved, n).toMatch(/^https:\/\/registry\.npmjs\.org\//);
    expect(execFileSync(process.execPath, ["--check", join(root, "scripts", "demo.mjs")]).toString()).toBe("");
  });
});
