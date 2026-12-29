import { privateKeyToAccount } from "viem/accounts";
import { buatDasbor } from "./dasbor/aplikasi.ts";
import { nyalakan } from "./nyalakan.ts";
import { bacaMode, batasHarga, batasHarian, JARINGAN, kunciAgen, PORT_DASBOR, USDC } from "./pengaturan.ts";
import { jalankanPenjual } from "./penjual/jalankan.ts";

try {
  const mode = bacaMode();
  const { app } = buatDasbor({
    akun: privateKeyToAccount(kunciAgen(mode)),
    penjual: await jalankanPenjual(true),
    jaringan: JARINGAN,
    token: USDC,
    batasHarga: batasHarga(),
    batasHarian: batasHarian(mode),
    mode,
  });
  await nyalakan(app, PORT_DASBOR);
  console.log(`Dashboard     http://127.0.0.1:${PORT_DASBOR}`);
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
}
