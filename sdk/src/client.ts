import { ExactEvmScheme } from "@x402/evm/exact/client";
import { decodePaymentResponseHeader, wrapFetchWithPayment, x402Client } from "@x402/fetch";
import type { PrivateKeyAccount } from "viem";
import { readJson, writeJson } from "./storage.ts";

export const BASE_SEPOLIA = "eip155:84532";
/** USDC on Base Sepolia, a test network. */
export const USDC_BASE_SEPOLIA = "0x036CbD53842c5426634e7929541eC2318f3dCF7e";

const MAX_SAVED = 1_000;

export interface ClientState {
  /** Day the counters belong to, in UTC. */
  day: string;
  /** Confirmed charges, in the smallest USDC unit. */
  spent: string;
  /** Signed, but the outcome is unknown. Still counts towards the daily limit. */
  pending: string;
  /** Last purchase per address. The label and its data always stay together. */
  saved: Record<string, { label: string; data: unknown }>;
}

export type Result<T = unknown> =
  /** Same data as last time. Free. */
  | { status: "unchanged"; data: T }
  /** New data. `price` is what was confirmed as charged, in the smallest USDC unit. */
  | { status: "new"; data: T; price: bigint; transaction: string }
  /** The seller can't confirm its latest data. Don't treat this as "nothing changed". */
  | { status: "unavailable"; message: string }
  /** Refused before signing, because of the token or a spending limit. */
  | { status: "refused"; message: string }
  | { status: "failed"; message: string };

export interface ClientOptions {
  /** Wallet that signs payments, for example from viem's `privateKeyToAccount`. */
  account: PrivateKeyAccount;
  /** Most to pay for one purchase, in USDC, such as "0.01". */
  maxPrice: string;
  /** Most to spend per UTC day, in USDC, such as "0.10". */
  dailyLimit: string;
  /** Default: Base Sepolia, a test network. */
  network?: `eip155:${number}`;
  /** The only token to pay with. It must have 6 decimals. Required for any other network. */
  asset?: string;
  /** State from an earlier run, as given to `onStateChange`. */
  state?: ClientState;
  /** Called on every change, including BEFORE a payment is sent. Save the state here. */
  onStateChange?: (state: ClientState) => void;
  /** `false` imitates a plain x402 client, which never sends a label. */
  sendLabels?: boolean;
  /** Replacement for the built-in `fetch`. */
  fetch?: typeof fetch;
  /** Clock, for tests. */
  now?: () => Date;
}

/** Buys from x402 APIs, but only when the data has changed, and never above your limits. */
export class Delta402Client {
  readonly state: ClientState;
  readonly #options: ClientOptions;
  readonly #asset: string;
  readonly #maxPrice: bigint;
  readonly #dailyLimit: bigint;
  readonly #fetch: typeof fetch;
  #queue: Promise<unknown> = Promise.resolve();
  #signed = 0n;
  #refusal: string | undefined;

  constructor(options: ClientOptions) {
    const network = options.network ?? BASE_SEPOLIA;
    const asset = options.asset ?? (network === BASE_SEPOLIA ? USDC_BASE_SEPOLIA : undefined);
    if (!asset) throw new Error(`\`asset\` is required for network ${network}.`);
    this.#options = options;
    this.#asset = asset.toLowerCase();
    this.#maxPrice = parseUsdc(options.maxPrice, "maxPrice");
    this.#dailyLimit = parseUsdc(options.dailyLimit, "dailyLimit");
    this.state = options.state ?? { day: this.#today(), spent: "0", pending: "0", saved: {} };

    const x402 = new x402Client()
      .register(network, new ExactEvmScheme(options.account))
      .onBeforePaymentCreation(async ({ selectedRequirements: r }) => {
        const price = BigInt(r.amount);
        const reason = this.#reasonToRefuse(r.asset, price);
        if (reason) {
          this.#refusal = reason;
          return { abort: true, reason };
        }
        // Written down before the signature leaves, so the limit holds even if the program dies.
        this.#signed = price;
        this.#update({ pending: String(BigInt(this.state.pending) + price) });
      });
    this.#fetch = wrapFetchWithPayment(options.fetch ?? fetch, x402) as typeof fetch;
  }

  /** Gets one address with GET. Calls run one at a time, so the spending limits always hold. */
  get<T = unknown>(url: string | URL): Promise<Result<T>> {
    const result = this.#queue.then(() => this.#get<T>(new URL(url).href));
    this.#queue = result.catch(() => {});
    return result;
  }

  async #get<T>(url: string): Promise<Result<T>> {
    const saved = this.state.saved[url];
    this.#signed = 0n;
    this.#refusal = undefined;

    let res: Response;
    let text: string;
    try {
      res = await this.#fetch(url, {
        headers: saved && this.#options.sendLabels !== false ? { "If-None-Match": saved.label } : {},
        // A redirect could lead to a seller you never chose.
        redirect: "error",
        signal: AbortSignal.timeout(60_000),
      });
      text = await res.text();
    } catch (e) {
      const refusal = this.#refusal as string | undefined;
      if (refusal) return { status: "refused", message: refusal };
      return { status: "failed", message: e instanceof Error ? e.message : String(e) };
    }

    const receipt = this.#recordPayment(res);

    if (res.status === 304 && saved && this.#signed === 0n) {
      return { status: "unchanged", data: saved.data as T };
    }
    if (res.status === 503) {
      return { status: "unavailable", message: "The seller can't confirm the latest data yet." };
    }
    if (res.status === 402) {
      return { status: "failed", message: `Payment rejected: ${rejectionReason(res, text)}` };
    }
    if (res.status !== 200 || text === "") {
      return { status: "failed", message: `Unexpected answer (status ${res.status}).` };
    }

    let data: unknown = text;
    if (/\bjson\b/i.test(res.headers.get("content-type") ?? "")) {
      try {
        data = JSON.parse(text);
      } catch {
        return { status: "failed", message: "The answer is not valid JSON." };
      }
    }
    this.#save(url, res.headers.get("etag"), data);
    return {
      status: "new", data: data as T, price: receipt?.price ?? 0n, transaction: receipt?.transaction ?? "",
    };
  }

  #save(url: string, label: string | null, data: unknown): void {
    const { [url]: _old, ...saved } = this.state.saved;
    if (label) saved[url] = { label, data };
    const extra = Object.keys(saved).length - MAX_SAVED;
    for (const oldest of Object.keys(saved).slice(0, Math.max(0, extra))) delete saved[oldest];
    this.#update({ saved });
  }

  #reasonToRefuse(asset: string, price: bigint): string | undefined {
    if (asset.toLowerCase() !== this.#asset) return "The seller asked for an unknown token.";
    if (price > this.#maxPrice) {
      return `The seller asked for ${formatUsdc(price)} USDC, above the limit of ${formatUsdc(this.#maxPrice)} USDC per purchase. Not paid.`;
    }
    if (this.state.day !== this.#today()) {
      this.#update({ day: this.#today(), spent: "0", pending: "0" });
    }
    const used = BigInt(this.state.spent) + BigInt(this.state.pending);
    return used + price > this.#dailyLimit ? "Daily spending limit reached." : undefined;
  }

  /** Moves the amount from "pending" to "spent" once the server proves that it was charged. */
  #recordPayment(res: Response): { price: bigint; transaction: string } | undefined {
    const header = res.headers.get("payment-response");
    if (this.#signed === 0n || !header) return undefined;
    let receipt;
    try {
      receipt = decodePaymentResponseHeader(header);
    } catch {
      return undefined;
    }
    if (!receipt.success) return undefined;
    const price = this.#signed;
    this.#update({
      spent: String(BigInt(this.state.spent) + price),
      pending: String(BigInt(this.state.pending) - price),
    });
    return { price, transaction: receipt.transaction };
  }

  #update(change: Partial<ClientState>): void {
    Object.assign(this.state, change);
    this.#options.onStateChange?.(this.state);
  }

  #today(): string {
    return (this.#options.now?.() ?? new Date()).toISOString().slice(0, 10);
  }
}

function rejectionReason(res: Response, body: string): string {
  for (const text of [res.headers.get("payment-required"), body]) {
    if (!text) continue;
    try {
      const json = JSON.parse(text.startsWith("{") ? text : Buffer.from(text, "base64").toString());
      if (typeof json.error === "string") return json.error;
    } catch {}
  }
  return "no reason given";
}

/**
 * Keeps the client's state in a file: `new Delta402Client({ ...stateFile("state.json"), ... })`.
 * Give every running program its own file. Two programs that share one overwrite each other.
 */
export function stateFile(path: string): Pick<ClientOptions, "state" | "onStateChange"> {
  const s = readJson(path) as Partial<ClientState> | undefined;
  const valid =
    typeof s?.day === "string" && typeof s.spent === "string" && typeof s.pending === "string" &&
    typeof s.saved === "object" && s.saved !== null;
  return { state: valid ? (s as ClientState) : undefined, onStateChange: (state) => writeJson(path, state) };
}

/** "0.10" becomes 100000n, because USDC has 6 decimals. */
export function parseUsdc(amount: string, name = "amount"): bigint {
  if (!/^\d+(\.\d{1,6})?$/.test(amount)) throw new Error(`\`${name}\` must be a number such as "0.10".`);
  const [whole, fraction = ""] = amount.split(".");
  return BigInt(whole + fraction.padEnd(6, "0"));
}

/** 100000n becomes "0.10". */
export function formatUsdc(amount: bigint): string {
  const text = amount.toString().padStart(7, "0");
  return `${text.slice(0, -6)}.${text.slice(-6).replace(/0{1,4}$/, "")}`;
}
