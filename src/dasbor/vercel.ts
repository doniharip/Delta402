import type { IncomingMessage, ServerResponse } from "node:http";
import { jalankanSesi, SesiSalah } from "./sesi.ts";

const MAKS_BADAN = 256_000;

/** Fungsi Vercel. GET /api/status memberi keadaan awal, POST /api/session menjalankan satu langkah. */
export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const jawab = (status: number, isi: unknown) => {
    res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    res.end(JSON.stringify(isi));
  };
  try {
    if (req.method === "GET") return jawab(200, (await jalankanSesi({})).status);
    if (req.method !== "POST") return jawab(405, { error: "Use GET or POST." });
    let badan = "";
    for await (const potongan of req.setEncoding("utf8")) {
      badan += potongan;
      if (badan.length > MAKS_BADAN) return jawab(413, { error: "The request is too large." });
    }
    jawab(200, await jalankanSesi(JSON.parse(badan)));
  } catch (e) {
    if (e instanceof SesiSalah) return jawab(400, { error: e.message });
    if (e instanceof SyntaxError) return jawab(400, { error: "Invalid request." });
    console.error(e);
    jawab(500, { error: "The server ran into a problem." });
  }
}
