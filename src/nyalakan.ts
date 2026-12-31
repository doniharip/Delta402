import type { Server } from "node:http";
import type { Express } from "express";

/** Hanya mendengarkan di komputer ini, tidak terbuka ke jaringan. */
export function nyalakan(app: Express, port: number): Promise<Server> {
  return new Promise((ok, gagal) => {
    const server = app.listen(port, "127.0.0.1", (e?: Error) => {
      if (!e) return ok(server);
      const kode = (e as NodeJS.ErrnoException).code;
      gagal(kode === "EADDRINUSE" ? new Error(`Port ${port} is already in use by another program.`) : e);
    });
  });
}
