import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { Request, RequestHandler } from "express";
import { readJson, writeJson } from "./storage.ts";

/** Milliseconds, or text such as "500ms", "10s", "10m", "1h". */
export type Duration = number | string;

export interface PayOnChangeOptions<T> {
  /** Secret used to sign labels (ETags). At least 32 random characters. */
  secret: string;
  /** Fetches the latest data for one key. Throw when the source fails. */
  fetchData: (key: string, signal: AbortSignal) => T | Promise<T>;
  /** The part of the data that counts as "new". Leave out fetch times and request IDs. */
  changeOn: (data: T) => unknown;
  /** Separates versions per resource. Leave out when everyone gets the same data. */
  key?: (req: Request) => string;
  /** Shortest time between two fetches for the same key. */
  refreshEvery: Duration;
  /** Data older than this is neither sold nor answered with 304. */
  staleAfter: Duration;
  /** File that keeps version numbers. Without it, every label dies when the server restarts. */
  storage?: string;
  /**
   * Derives labels from the data itself, so nothing is stored and any number of servers agree.
   * Use it on Vercel and other serverless hosts, with the same `secret` everywhere.
   * The difference: when data returns to an old value, a buyer who still holds that value gets 304.
   */
  stateless?: boolean;
  /** Time limit for one fetch. Default: 10 seconds. */
  timeout?: Duration;
  /** Most keys remembered at once. Default: 10,000. */
  maxKeys?: number;
  /** Called when fetching data fails. Default: writes to the console. */
  onError?: (error: unknown) => void;
  /** Clock, for tests. */
  now?: () => number;
}

export interface PayOnChange {
  /** Goes BEFORE the x402 middleware. */
  gate: RequestHandler;
  /** Goes AFTER the x402 middleware. */
  send: RequestHandler;
  /** Forgets a key. With versions (not `stateless`), all of its old labels stop working. */
  forget: (key: string) => void;
}

/** What is written to disk. `origin` is random, so an old version number is never reused. */
interface Version {
  origin: string;
  number: number;
  fingerprint: string;
}

interface Snapshot {
  label: string;
  /** Already text, so it can't change along with the original object. */
  body: string;
  fetchedAt: number;
}

interface Entry {
  snapshot?: Snapshot;
  retryAt: number;
  running?: Promise<void>;
}

const RETRY_AFTER_FAILURE = 5_000;
const LABEL_PATTERN = /^(?:W\/)?"([0-9a-f]{64})"$/;

/** Lets buyers check for free and pay only when the data has changed. */
export function payOnChange<T>(options: PayOnChangeOptions<T>): PayOnChange {
  if (typeof options.secret !== "string" || options.secret.length < 32) {
    throw new Error("`secret` is required and needs at least 32 random characters.");
  }
  if (options.stateless && options.storage) {
    throw new Error("Use either `storage` or `stateless`, not both.");
  }
  const refreshEvery = toMilliseconds(options.refreshEvery, "refreshEvery");
  const staleAfter = toMilliseconds(options.staleAfter, "staleAfter");
  const timeout = toMilliseconds(options.timeout ?? "10s", "timeout");
  if (staleAfter < refreshEvery) throw new Error("`staleAfter` can't be shorter than `refreshEvery`.");
  const maxKeys = options.maxKeys ?? 10_000;
  const now = options.now ?? Date.now;
  const onError = options.onError ?? ((e: unknown) => console.error("Fetching data failed:", e));

  const versions = loadVersions(options.storage);
  const entries = new Map<string, Entry>();
  const passed = new WeakMap<Request, { label: string; body: string }>();

  const hmac = (...parts: (string | number)[]) =>
    createHmac("sha256", options.secret).update(JSON.stringify(parts)).digest("hex");

  function saveVersion(key: string, version: Version | undefined): void {
    const next = new Map(versions);
    if (version) next.set(key, version);
    else next.delete(key);
    // The file is written first. If that fails, the new version is neither used nor sold.
    if (options.storage) writeJson(options.storage, { format: 2, versions: [...next] });
    if (version) versions.set(key, version);
    else versions.delete(key);
  }

  function labelFor(key: string, data: T): string {
    const content = stableJson(options.changeOn(data));
    if (options.stateless) return hmac("content", key, content);
    const fingerprint = hmac("fingerprint", content);
    let version = versions.get(key);
    if (version?.fingerprint !== fingerprint) {
      version = version
        ? { origin: version.origin, number: version.number + 1, fingerprint }
        : { origin: randomBytes(16).toString("hex"), number: 1, fingerprint };
      saveVersion(key, version);
    }
    return hmac("version", key, version.origin, version.number);
  }

  async function refresh(key: string, entry: Entry): Promise<void> {
    const startedAt = now();
    try {
      const data = await withTimeout((s) => options.fetchData(key, s), timeout);
      const body = JSON.stringify(data);
      if (body === undefined) throw new Error("`fetchData` returned no data.");
      entry.snapshot = { label: labelFor(key, data), body, fetchedAt: startedAt };
      entry.retryAt = startedAt + refreshEvery;
    } catch (error) {
      entry.retryAt = now() + Math.min(refreshEvery, RETRY_AFTER_FAILURE);
      onError(error);
    }
  }

  /** Returns fresh data, or undefined when the server can't vouch for it. */
  async function getSnapshot(key: string): Promise<Snapshot | undefined> {
    let entry = entries.get(key);
    if (!entry) {
      if (entries.size >= maxKeys) throw new Error(`More than ${maxKeys} keys.`);
      entry = { retryAt: 0 };
      entries.set(key, entry);
    }
    if (entry.running || now() >= entry.retryAt) {
      const own = entry;
      // Requests that arrive together wait for the same fetch.
      entry.running ??= refresh(key, entry).finally(() => (own.running = undefined));
      await entry.running;
    }
    const s = entry.snapshot;
    return s && now() - s.fetchedAt <= staleAfter ? s : undefined;
  }

  const gate: RequestHandler = async (req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    let snapshot: Snapshot | undefined;
    try {
      snapshot = await getSnapshot(options.key ? options.key(req) : "");
    } catch (error) {
      onError(error);
    }
    if (!snapshot) {
      res.status(503).set("Retry-After", "5");
      res.json({ error: "The latest data can't be confirmed yet. You were not charged." });
      return;
    }

    if (labelMatches(req.headers["if-none-match"], snapshot.label)) {
      res.set("ETag", `"${snapshot.label}"`).status(304).end();
      return;
    }

    // Express runs its own 304 check when it sends the answer. If these headers stay, a value
    // such as `*` makes the buyer pay and then receive an empty body.
    delete req.headers["if-none-match"];
    delete req.headers["if-modified-since"];
    passed.set(req, { label: snapshot.label, body: snapshot.body });
    next();
  };

  const send: RequestHandler = (req, res, next) => {
    // Uses the copy the gate checked, not data that may have changed since.
    const content = passed.get(req);
    if (!content) {
      next(new Error("`send` was called without `gate` in front of it."));
      return;
    }
    res.set("Cache-Control", "private, no-store");
    res.set("ETag", `"${content.label}"`);
    res.type("json").send(content.body);
  };

  function forget(key: string): void {
    entries.delete(key);
    if (versions.has(key)) saveVersion(key, undefined);
  }

  return { gate, send, forget };
}

/** Accepts exactly one label. `*`, lists, and any other shape count as having no label. */
function labelMatches(header: string | undefined, label: string): boolean {
  const sent = header === undefined ? undefined : LABEL_PATTERN.exec(header.trim())?.[1];
  return sent !== undefined && timingSafeEqual(Buffer.from(sent), Buffer.from(label));
}

/** JSON with a fixed field order, so {a,b} and {b,a} count as the same data. */
function stableJson(value: unknown): string {
  const text = JSON.stringify(value);
  if (text === undefined) throw new Error("`changeOn` returned no value.");
  return JSON.stringify(JSON.parse(text), (_field, v) =>
    v !== null && typeof v === "object" && !Array.isArray(v)
      ? { fields: Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)) }
      : v,
  );
}

function loadVersions(path: string | undefined): Map<string, Version> {
  const saved = path ? (readJson(path) as { versions?: [string, Version][] } | undefined) : undefined;
  return new Map(Array.isArray(saved?.versions) ? saved.versions : []);
}

function withTimeout<T>(work: (s: AbortSignal) => T | Promise<T>, ms: number): Promise<T> {
  const controller = new AbortController();
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      const error = new Error(`The data source did not answer within ${ms} ms.`);
      controller.abort(error);
      reject(error);
    }, ms);
    Promise.resolve()
      .then(() => work(controller.signal))
      .then(resolve, reject)
      .finally(() => clearTimeout(timer));
  });
}

const UNITS: Record<string, number> = { ms: 1, s: 1_000, m: 60_000, h: 3_600_000 };

export function toMilliseconds(duration: Duration, name = "duration"): number {
  const match = typeof duration === "string" ? /^(\d+)(ms|s|m|h)$/.exec(duration) : null;
  const ms = match ? Number(match[1]) * UNITS[match[2]!]! : duration;
  if (typeof ms !== "number" || !Number.isFinite(ms) || ms <= 0) {
    throw new Error(`\`${name}\` is invalid. Valid examples: "10s", "10m", or 5000.`);
  }
  return ms;
}
