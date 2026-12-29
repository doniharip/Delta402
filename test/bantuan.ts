import { mkdtempSync, rmSync } from "node:fs";
import http, { type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { ExactEvmScheme } from "@x402/evm/exact/client";
import { x402Client, x402HTTPClient } from "@x402/fetch";
import type { Express } from "express";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

export const JARINGAN = "eip155:84532";
export const PENJUAL = "0x000000000000000000000000000000000000dEaD";
export const RAHASIA = "rahasia-khusus-pengujian-0123456789abcdef";

export interface Jawaban {
  status: number;
  header: http.IncomingHttpHeaders;
  isi: string;
}

export async function nyalakan(t: TestContext, app: Express): Promise<string> {
  const server = await new Promise<Server>((ok, gagal) => {
    const s = app.listen(0, "127.0.0.1", (e?: Error) => (e ? gagal(e) : ok(s)));
  });
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

export function folderSementara(t: TestContext): string {
  const folder = mkdtempSync(join(tmpdir(), "delta402-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  return folder;
}

/** HTTP mentah. `fetch` bawaan Node bisa menyembunyikan bug 304 (lihat PRD bagian 5). */
export function minta(
  alamat: string,
  header: Record<string, string> = {},
  method = "GET",
  badan?: unknown,
): Promise<Jawaban> {
  return new Promise((ok, gagal) => {
    const teks = badan === undefined ? undefined : JSON.stringify(badan);
    const headers = teks === undefined ? header : { "Content-Type": "application/json", ...header };
    const r = http.request(alamat, { method, headers }, (res) => {
      let isi = "";
      res.setEncoding("utf8");
      res.on("data", (d) => (isi += d));
      res.on("end", () => ok({ status: res.statusCode!, header: res.headers, isi }));
    });
    r.on("error", gagal);
    r.end(teks);
  });
}

const klien = new x402HTTPClient(
  new x402Client().register(
    JARINGAN,
    new ExactEvmScheme(privateKeyToAccount(generatePrivateKey())),
  ),
);

/** Membuat header pembayaran dari jawaban 402. */
export async function tandaTangani(j402: Jawaban): Promise<Record<string, string>> {
  const syarat = klien.getPaymentRequiredResponse((n) => {
    const v = j402.header[n.toLowerCase()];
    return Array.isArray(v) ? v[0] : v;
  });
  return klien.encodePaymentSignatureHeader(await klien.createPaymentPayload(syarat));
}

/** Alur beli lengkap: 402, tanda tangan, lalu panggil lagi dengan header yang sama. */
export async function beli(
  alamat: string,
  header: Record<string, string> = {},
  diAntara?: () => void,
): Promise<Jawaban> {
  const pertama = await minta(alamat, header);
  if (pertama.status !== 402) throw new Error(`Seharusnya 402, ternyata ${pertama.status}`);
  const bayar = await tandaTangani(pertama);
  diAntara?.();
  return minta(alamat, { ...header, ...bayar });
}
