import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

export type Row = Record<string, unknown>;
export type Db = DatabaseSync;

export function openDb(path: string): DatabaseSync {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 4000;");
  return db;
}

/** Runs `fn` in one transaction: all of it is stored, or none. Calls may nest. */
export function tx<T>(db: DatabaseSync, fn: () => T): T {
  if (db.isTransaction) return fn();
  db.exec("BEGIN IMMEDIATE");
  try { const r = fn(); db.exec("COMMIT"); return r; } catch (e) { db.exec("ROLLBACK"); throw e; }
}

export const sha = (s: string) => createHash("sha256").update(s).digest("hex");
export const secret = (prefix: string, bytes = 32) => `${prefix}${randomBytes(bytes).toString("base64url")}`;
export const shortId = () => randomBytes(6).toString("hex");
export const nowIso = () => new Date().toISOString();
export const daysFromNow = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();
