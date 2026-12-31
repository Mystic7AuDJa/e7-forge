// SQLite persistence via sql.js (WASM, no native rebuild needed on Windows).
// sql.js keeps the database in memory; flush() writes it to disk a moment
// after each change. Writes are synchronous, so a write transaction is only
// ever open inside tx(); one left open by a failed write would block every
// later save, which is why tx() always commits or rolls back.
import fs from "node:fs";
import path from "node:path";
import initSqlJs, { type Database } from "sql.js";
import { dedupeHeroes, dedupeItems } from "../src/engine/inventory";
import type { Account, Hero, Item } from "../src/engine/types";

export type StoreStatus =
  | { ok: true; at: string; recovered?: boolean }
  | { ok: false; at: string; message: string; retrying: boolean };

/** File errors that usually clear on their own: OneDrive syncing, antivirus scans, a file browser preview. */
const TRANSIENT = new Set(["EBUSY", "EPERM", "EACCES", "EAGAIN", "UNKNOWN"]);
const RETRY_MS = [500, 1000, 2000, 4000, 8000, 15000];

const sleepSync = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

export class Store {
  private db!: Database;
  private file: string;
  private saveTimer: NodeJS.Timeout | null = null;
  private txDepth = 0;
  private dirty = false;
  private attempt = 0;
  private failing = false;
  private notified = false;
  /** Told when saving to disk starts failing or recovers, so the UI can say so. */
  onStatus: (s: StoreStatus) => void = () => undefined;

  constructor(dir: string) {
    fs.mkdirSync(dir, { recursive: true });
    this.file = path.join(dir, "e7forge.sqlite");
  }

  get path() { return this.file; }

  async open(wasmPath: string) {
    const SQL = await initSqlJs({ locateFile: () => wasmPath });
    const buf = fs.existsSync(this.file) ? fs.readFileSync(this.file) : undefined;
    this.db = buf ? new SQL.Database(buf) : new SQL.Database();
    this.db.run(`
      CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT);
      CREATE TABLE IF NOT EXISTS heroes (id TEXT PRIMARY KEY, json TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS items (id TEXT PRIMARY KEY, json TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS community (hero TEXT PRIMARY KEY, fetched_at TEXT, json TEXT);
      CREATE TABLE IF NOT EXISTS snapshots (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT, source TEXT, heroes INTEGER, items INTEGER, avg_gs REAL, json TEXT);
      CREATE TABLE IF NOT EXISTS hero_tags (hero TEXT PRIMARY KEY, tags TEXT, fetched_at TEXT);
    `);
  }

  /** True while a write transaction is open (one of ours, or one a failed write left behind). */
  get inTransaction() { return this.txDepth > 0; }

  /** Runs fn in one transaction: it all lands, or none of it does. */
  tx<T>(fn: () => T): T {
    if (this.txDepth > 0) { this.txDepth++; try { return fn(); } finally { this.txDepth--; } }
    this.db.run("BEGIN");
    this.txDepth = 1;
    try {
      const out = fn();
      this.db.run("COMMIT");
      return out;
    } catch (e) {
      try { this.db.run("ROLLBACK"); } catch { /* already rolled back by SQLite */ }
      throw e;
    } finally {
      this.txDepth = 0;
    }
  }

  private persist() {
    this.dirty = true;
    // After giving up on a locked file, a new change starts a fresh round of retries.
    if (this.attempt >= RETRY_MS.length) { this.attempt = 0; this.notified = false; }
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.flushSafe(), 300);
  }

  /** Timer-driven save: never throws, retries file locks with a growing delay. */
  private flushSafe() {
    this.saveTimer = null;
    try {
      this.flush();
    } catch (e: any) {
      const retrying = this.attempt < RETRY_MS.length;
      const message = describeSaveError(e, this.file);
      console.error("E7 Forge: database save failed:", e);
      this.failing = true;
      // A lock that clears on the first quick retry isn't worth a message; a lasting one is.
      if (!retrying || (this.attempt >= 2 && !this.notified)) {
        this.notified = true;
        this.onStatus({ ok: false, at: new Date().toISOString(), message, retrying });
      }
      if (retrying) this.saveTimer = setTimeout(() => this.flushSafe(), RETRY_MS[this.attempt++]);
    }
  }

  /**
   * Writes the database to disk. Waits if a write is in progress, and retries a
   * locked file a few times (sync = true blocks briefly, for shutdown). Throws if
   * it still can't save; the in-memory data is kept and saved on the next change.
   */
  flush(opts: { sync?: boolean } = {}) {
    if (this.saveTimer) { clearTimeout(this.saveTimer); this.saveTimer = null; }
    if (this.txDepth > 0) {
      // Called from inside a write (can't happen from the timer); save once it ends.
      this.persist();
      return;
    }
    const data = this.exportBytes();
    const tries = opts.sync ? 5 : 1;
    for (let i = 0; ; i++) {
      try {
        this.writeFile(data);
        break;
      } catch (e: any) {
        if (i + 1 >= tries || !TRANSIENT.has(e?.code)) throw e;
        sleepSync(200 * (i + 1));
      }
    }
    const told = this.notified;
    this.dirty = false;
    this.attempt = 0;
    this.failing = false;
    this.notified = false;
    if (told) this.onStatus({ ok: true, at: new Date().toISOString(), recovered: true });
  }

  /** Whether there are changes not yet written to disk. */
  get unsaved() { return this.dirty; }

  private exportBytes(): Uint8Array {
    try {
      return this.db.export();
    } catch (e: any) {
      if (!/busy or locked/i.test(String(e?.message))) throw e;
      // Our own writes are synchronous and always close their transaction, so an
      // open one here was left behind by a failed write. Undo it and save the rest.
      console.error("E7 Forge: rolling back a transaction left open by a failed write");
      try { this.db.run("ROLLBACK"); } catch { /* nothing to roll back */ }
      return this.db.export();
    }
  }

  private writeFile(data: Uint8Array) {
    const tmp = this.file + ".tmp";
    fs.writeFileSync(tmp, Buffer.from(data));
    try {
      if (fs.existsSync(this.file)) fs.copyFileSync(this.file, this.file + ".bak");
    } catch (e: any) {
      if (!TRANSIENT.has(e?.code)) throw e; // a stale backup is fine; the save itself matters
    }
    try {
      fs.renameSync(tmp, this.file);
    } catch (e: any) {
      if (!TRANSIENT.has(e?.code)) throw e;
      // Windows can refuse to replace a file another program has open; copying over it often still works.
      fs.copyFileSync(tmp, this.file);
      try { fs.unlinkSync(tmp); } catch { /* leftover tmp is harmless */ }
    }
  }

  get<T>(key: string, fallback: T): T {
    const r = this.db.exec("SELECT value FROM kv WHERE key = ?", [key]);
    if (!r.length) return fallback;
    try { return JSON.parse(String(r[0].values[0][0])) as T; } catch { return fallback; }
  }

  set(key: string, value: unknown) {
    this.db.run("INSERT INTO kv(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", [key, JSON.stringify(value)]);
    this.persist();
  }

  loadAccount(): Account | null {
    const heroes = this.db.exec("SELECT json FROM heroes")[0]?.values.map((v) => JSON.parse(String(v[0])) as Hero) ?? [];
    const items = this.db.exec("SELECT json FROM items")[0]?.values.map((v) => JSON.parse(String(v[0])) as Item) ?? [];
    if (!heroes.length && !items.length) return null;
    const meta = this.get<{ importedAt: string; source: string }>("account_meta", { importedAt: "", source: "" });
    const artifacts = this.get<Account["artifacts"]>("account_artifacts", undefined);
    return { heroes, items, ...meta, ...(artifacts ? { artifacts } : {}) };
  }

  saveAccount(acc: Account, snapshot = true) {
    const { heroes } = dedupeHeroes(acc.heroes);
    const { items } = dedupeItems(acc.items);
    this.tx(() => {
      // Upsert everything in the account, then drop rows it no longer has.
      this.replaceRows("heroes", heroes);
      this.replaceRows("items", items);
      this.db.run("INSERT INTO kv(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        ["account_meta", JSON.stringify({ importedAt: acc.importedAt, source: acc.source })]);
      if (acc.artifacts) this.db.run("INSERT INTO kv(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        ["account_artifacts", JSON.stringify(acc.artifacts)]);
      if (snapshot) {
        const finished = items.filter((i) => i.enhance >= 15);
        const avg = finished.length ? finished.reduce((a, i) => a + (i.gs ?? 0), 0) / finished.length : 0;
        this.db.run("INSERT INTO snapshots(at,source,heroes,items,avg_gs,json) VALUES(?,?,?,?,?,?)",
          [acc.importedAt, acc.source, heroes.length, items.length, Math.round(avg * 10) / 10, JSON.stringify({ ...acc, heroes, items })]);
        // keep the 25 most recent full snapshots
        this.db.run("DELETE FROM snapshots WHERE id NOT IN (SELECT id FROM snapshots ORDER BY id DESC LIMIT 25)");
      }
    });
    this.persist();
  }

  private replaceRows(table: "heroes" | "items", rows: (Hero | Item)[]) {
    const up = this.db.prepare(`INSERT INTO ${table}(id,json) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET json = excluded.json`);
    try { for (const r of rows) up.run([r.id, JSON.stringify(r)]); } finally { up.free(); }
    this.db.run(`CREATE TEMP TABLE IF NOT EXISTS keep_ids (id TEXT PRIMARY KEY)`);
    this.db.run(`DELETE FROM keep_ids`);
    const keep = this.db.prepare(`INSERT OR IGNORE INTO keep_ids(id) VALUES(?)`);
    try { for (const r of rows) keep.run([r.id]); } finally { keep.free(); }
    this.db.run(`DELETE FROM ${table} WHERE id NOT IN (SELECT id FROM keep_ids)`);
    this.db.run(`DELETE FROM keep_ids`);
  }

  snapshots() {
    const r = this.db.exec("SELECT id, at, source, heroes, items, avg_gs FROM snapshots ORDER BY id DESC");
    return (r[0]?.values ?? []).map(([id, at, source, heroes, items, avgGs]) => ({ id, at, source, heroes, items, avgGs }));
  }

  restoreSnapshot(id: number): Account | null {
    const r = this.db.exec("SELECT json FROM snapshots WHERE id = ?", [id]);
    return r.length ? (JSON.parse(String(r[0].values[0][0])) as Account) : null;
  }

  community(hero: string): { fetchedAt: string; builds: unknown[] } | null {
    const r = this.db.exec("SELECT fetched_at, json FROM community WHERE hero = ?", [hero]);
    if (!r.length) return null;
    return { fetchedAt: String(r[0].values[0][0]), builds: JSON.parse(String(r[0].values[0][1])) };
  }

  saveCommunity(hero: string, builds: unknown[]) {
    this.db.run("INSERT INTO community(hero,fetched_at,json) VALUES(?,?,?) ON CONFLICT(hero) DO UPDATE SET fetched_at=excluded.fetched_at, json=excluded.json",
      [hero, new Date().toISOString(), JSON.stringify(builds)]);
    this.persist();
  }

  heroTags(): Record<string, string[]> {
    const r = this.db.exec("SELECT hero, tags FROM hero_tags");
    return Object.fromEntries((r[0]?.values ?? []).map(([h, t]) => [String(h), JSON.parse(String(t))]));
  }

  saveHeroTags(hero: string, tags: string[]) {
    this.db.run("INSERT INTO hero_tags(hero,tags,fetched_at) VALUES(?,?,?) ON CONFLICT(hero) DO UPDATE SET tags=excluded.tags, fetched_at=excluded.fetched_at",
      [hero, JSON.stringify(tags), new Date().toISOString()]);
    this.persist();
  }

  /** Import/merge a whole JSON backup. */
  exportAll() {
    return { account: this.loadAccount(), settings: this.get("settings", {}) };
  }
}

/** A save error in words a player can act on. */
export function describeSaveError(e: any, file: string): string {
  const code = e?.code as string | undefined;
  if (code && TRANSIENT.has(code)) {
    const cloud = /onedrive|dropbox|google drive|icloud/i.test(file) ? " The data folder is inside a synced cloud folder, which can hold the file while it uploads." : "";
    return `Couldn't save your E7 Forge data: the database file is in use by another program (${code}).${cloud} Your changes are kept and saving will be retried.`;
  }
  if (code === "ENOSPC") return "Couldn't save your E7 Forge data: the disk is full.";
  return `Couldn't save your E7 Forge data: ${e?.message ?? e}`;
}
