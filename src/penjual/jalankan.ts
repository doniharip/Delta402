import { HTTPFacilitatorClient } from "@x402/core/server";
import { nyalakan } from "../nyalakan.ts";
import {
  alamatPenjual, bacaMode, FOLDER_DATA, JARINGAN, PORT_PENJUAL, rahasiaTanda, URL_FACILITATOR,
} from "../pengaturan.ts";
import { buatPenjual } from "./aplikasi.ts";
import { FacilitatorSimulasi } from "./facilitator-simulasi.ts";

/** Menyalakan API penjual. Dipakai oleh `npm run penjual` dan `npm run demo`. */
export async function jalankanPenjual(demo: boolean): Promise<string> {
  const mode = bacaMode();
  const { app } = buatPenjual({
    facilitator:
      mode === "testnet"
        ? new HTTPFacilitatorClient({ url: URL_FACILITATOR })
        : new FacilitatorSimulasi(JARINGAN),
    jaringan: JARINGAN,
    dompet: alamatPenjual(mode),
    rahasia: rahasiaTanda(),
    folderData: FOLDER_DATA,
    // Data tiruan ada di memori, jadi boleh sering diambil. Untuk sumber asli, pakai menit.
    tiap: "1s",
    basiSetelah: "5s",
    demo,
  });
  await nyalakan(app, PORT_PENJUAL);
  const alamat = `http://127.0.0.1:${PORT_PENJUAL}`;
  console.log(`Seller API    ${alamat}  (mode: ${mode})`);
  return alamat;
}

if (import.meta.main) await jalankanPenjual(process.env.DEMO === "1");
