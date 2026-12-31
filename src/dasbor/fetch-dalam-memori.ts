import http from "node:http";
import { duplexPair } from "node:stream";
import type { Express } from "express";

/** `fetch` yang bicara HTTP asli ke sebuah app Express tanpa membuka port. Hanya untuk GET. */
export function fetchDalamMemori(app: Express): typeof fetch {
  const server = http.createServer(app);
  return (alamat, opsi) =>
    new Promise((ok, gagal) => {
      const minta = new Request(alamat, opsi);
      const [sisiAgen, sisiServer] = duplexPair();
      server.emit("connection", sisiServer);
      http.request(
        minta.url,
        {
          headers: { ...Object.fromEntries(minta.headers), connection: "close" },
          createConnection: () => sisiAgen,
          signal: minta.signal,
        },
        (res) => {
          const potongan: Buffer[] = [];
          res.on("data", (d: Buffer) => potongan.push(d));
          res.on("error", gagal);
          res.on("end", () => {
            const headers = Object.entries(res.headers).map(([n, v]) => [n, String(v)] as [string, string]);
            // Response menolak isi untuk status 304, walaupun kosong.
            const isi = potongan.length ? Buffer.concat(potongan) : null;
            ok(new Response(isi, { status: res.statusCode, headers }));
          });
        },
      ).on("error", gagal).end();
    });
}
