import { readFileSync } from "node:fs";
import semver from "semver";

/** Membaca nama dan versi semua library dari package-lock.json (lockfileVersion 2 atau 3). */
export function bacaPackageLock(path: string): Record<string, string[]> {
  const lock = JSON.parse(readFileSync(path, "utf8")) as {
    packages?: Record<string, { name?: string; version?: string; link?: boolean }>;
  };
  if (!lock.packages) throw new Error(`${path} is not a package-lock.json of version 2 or 3.`);
  const hasil = new Map<string, Set<string>>();
  for (const [lokasi, p] of Object.entries(lock.packages)) {
    const posisi = lokasi.lastIndexOf("node_modules/");
    if (posisi < 0 || p.link || !semver.valid(p.version)) continue;
    const nama = p.name ?? lokasi.slice(posisi + "node_modules/".length);
    hasil.set(nama, (hasil.get(nama) ?? new Set()).add(p.version!));
  }
  return Object.fromEntries([...hasil].sort().map(([n, v]) => [n, [...v].sort()]));
}
