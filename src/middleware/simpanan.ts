import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

/** Menulis JSON lewat file sementara, supaya file lama tetap utuh kalau proses mati di tengah jalan. */
export function tulisJson(path: string, isi: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  const sementara = `${path}.tmp`;
  writeFileSync(sementara, JSON.stringify(isi), { mode: 0o600 });
  for (let percobaan = 1; ; percobaan++) {
    try {
      renameSync(sementara, path);
      return;
    } catch (e) {
      // Di Windows, antivirus kadang mengunci file sesaat.
      const kode = (e as NodeJS.ErrnoException).code;
      if (percobaan >= 5 || (kode !== "EPERM" && kode !== "EBUSY" && kode !== "EACCES")) throw e;
    }
  }
}

/** Mengembalikan undefined kalau file belum ada atau isinya rusak (file rusak disisihkan). */
export function bacaJson(path: string): unknown {
  let teks: string;
  try {
    teks = readFileSync(path, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw e;
  }
  try {
    return JSON.parse(teks);
  } catch {
    renameSync(path, `${path}.rusak-${Date.now()}`);
    console.warn(`File ${path} rusak dan disisihkan. Dimulai dari kosong.`);
    return undefined;
  }
}
