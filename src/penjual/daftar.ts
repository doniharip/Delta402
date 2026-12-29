import { randomBytes } from "node:crypto";
import semver from "semver";
import { bacaJson, tulisJson } from "../middleware/simpanan.ts";
import type { Library } from "./celah.ts";

const MAKS_LIBRARY = 3_000;
const MAKS_DAFTAR = 5_000;
const HARI = 86_400_000;
const UMUR_TANPA_DIPAKAI = 30 * HARI;

interface Daftar {
  library: Library[];
  dipakai: number;
}

export class MasukanSalah extends Error {}

/** Menerima { "lodash": "4.17.20" } atau { "lodash": ["4.17.20", "3.10.1"] }. */
export function periksaLibrary(masukan: unknown): Library[] {
  if (masukan === null || typeof masukan !== "object" || Array.isArray(masukan)) {
    throw new MasukanSalah('Send an object of names and versions, for example {"lodash":"4.17.20"}.');
  }
  const hasil: Library[] = [];
  for (const [nama, nilai] of Object.entries(masukan)) {
    if (!/^(@[\w.~-]+\/)?[\w.~-]{1,214}$/.test(nama)) throw new MasukanSalah("One of the library names is invalid.");
    for (const versi of new Set(Array.isArray(nilai) ? nilai : [nilai])) {
      if (typeof versi !== "string" || !semver.valid(versi)) {
        throw new MasukanSalah(`The version for ${nama} is invalid.`);
      }
      hasil.push([nama, versi]);
      if (hasil.length > MAKS_LIBRARY) throw new MasukanSalah(`At most ${MAKS_LIBRARY} libraries per list.`);
    }
  }
  if (hasil.length === 0) throw new MasukanSalah("The library list is empty.");
  return hasil;
}

/** Menyimpan daftar library pengguna. Isinya sensitif, jadi tidak pernah ditulis ke log. */
export class PenyimpanDaftar {
  readonly #isi: Map<string, Daftar>;
  readonly #path: string;
  readonly #saatDihapus: (id: string) => void;

  constructor(path: string, saatDihapus: (id: string) => void) {
    this.#path = path;
    this.#saatDihapus = saatDihapus;
    const tersimpan = bacaJson(path);
    this.#isi = new Map(Array.isArray(tersimpan) ? (tersimpan as [string, Daftar][]) : []);
  }

  tambah(library: Library[]): string {
    this.#bersihkan();
    if (this.#isi.size >= MAKS_DAFTAR) throw new Error("Penyimpanan daftar penuh.");
    const id = randomBytes(16).toString("hex");
    this.#isi.set(id, { library, dipakai: Date.now() });
    try {
      this.#simpan();
    } catch (e) {
      this.#isi.delete(id);
      throw e;
    }
    return id;
  }

  ambil(id: string): Library[] | undefined {
    const daftar = this.#isi.get(id);
    if (!daftar) return undefined;
    const kini = Date.now();
    // Cukup dicatat sekali sehari, supaya pengecekan gratis tidak menulis ke disk terus.
    if (kini - daftar.dipakai > HARI) {
      daftar.dipakai = kini;
      this.#simpan();
    }
    return daftar.library;
  }

  #bersihkan(): void {
    const batas = Date.now() - UMUR_TANPA_DIPAKAI;
    for (const [id, d] of this.#isi) {
      if (d.dipakai < batas) {
        this.#isi.delete(id);
        this.#saatDihapus(id);
      }
    }
  }

  #simpan(): void {
    tulisJson(this.#path, [...this.#isi]);
  }
}
