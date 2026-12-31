import semver from "semver";

export type Tingkat = "medium" | "high" | "critical";

export interface Celah {
  id: string;
  library: string;
  /** Versi yang terkena, dalam format semver. */
  rentang: string;
  tingkat: Tingkat;
  ringkasan: string;
  perbaikan: string;
}

/** [nama library, versi] */
export type Library = [nama: string, versi: string];

export interface Laporan {
  sample_data: true;
  library_count: number;
  vulnerabilities: {
    id: string;
    library: string;
    your_version: string;
    severity: Tingkat;
    summary: string;
    fix: string;
  }[];
}

type Contoh = Pick<Celah, "library" | "rentang" | "tingkat" | "ringkasan" | "perbaikan">;

const CONTOH: Contoh[] = [
  { library: "lodash", rentang: "<4.17.21", tingkat: "high", ringkasan: "Example: commands can be injected through a template.", perbaikan: "upgrade to 4.17.21" },
  { library: "express", rentang: "<4.19.2", tingkat: "medium", ringkasan: "Example: users can be redirected to an outside address.", perbaikan: "upgrade to 4.19.2" },
  { library: "axios", rentang: "<0.21.1", tingkat: "high", ringkasan: "Example: requests can be steered to an internal server.", perbaikan: "upgrade to 0.21.1" },
  { library: "minimist", rentang: "<1.2.6", tingkat: "critical", ringkasan: "Example: prototype pollution.", perbaikan: "upgrade to 1.2.6" },
];

/** Library yang tidak dipakai agen contoh, untuk menunjukkan bahwa agen tidak ikut ditagih. */
const CONTOH_LAIN: Contoh[] = [
  { library: "some-other-library", rentang: "*", tingkat: "high", ringkasan: "Example: a vulnerability in a library you don't use.", perbaikan: "switch to another library" },
];

/** Library yang dipakai agen contoh di dashboard. */
export const LIBRARY_CONTOH: Record<string, string> = {
  axios: "0.21.0",
  express: "4.17.1",
  lodash: "4.17.20",
  minimist: "1.2.5",
};

/** Sumber data TIRUAN. Untuk data asli, ganti kelas ini dengan pengambil data dari OSV atau NVD. */
export class SumberCelahTiruan {
  rusak = false;
  readonly #celah: Celah[] = [];
  #berikutnya = 0;

  ambil(): readonly Celah[] {
    if (this.rusak) throw new Error("The vulnerability source can't be reached.");
    return this.#celah;
  }

  munculkan(library?: string): Celah {
    const pilihan = library === "lain" ? CONTOH_LAIN : CONTOH;
    const contoh: Contoh =
      library && library !== "lain"
        ? { library, rentang: "*", tingkat: "high", ringkasan: "Example: made up for the demo.", perbaikan: "upgrade to the latest version" }
        : pilihan[this.#berikutnya % pilihan.length]!;
    if (!library) this.#berikutnya++;
    const nomor = String(this.#celah.length + 1).padStart(4, "0");
    const celah = { id: `DEMO-${nomor}`, ...contoh };
    this.#celah.push(celah);
    return celah;
  }
}

/** Hanya mengambil celah yang benar-benar mengenai versi di daftar. */
export function buatLaporan(library: readonly Library[], semua: readonly Celah[]): Laporan {
  const vulnerabilities = semua.flatMap((c) =>
    library
      .filter(([n, v]) => n === c.library && semver.satisfies(v, c.rentang, { includePrerelease: true }))
      .map(([, your_version]) => ({
        id: c.id,
        library: c.library,
        your_version,
        severity: c.tingkat,
        summary: c.ringkasan,
        fix: c.perbaikan,
      })),
  );
  return { sample_data: true, library_count: library.length, vulnerabilities };
}
