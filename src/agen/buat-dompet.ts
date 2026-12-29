import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

// Membuat dompet khusus testnet dan menyimpan kuncinya di .env. Kuncinya tidak pernah ditampilkan.
const isi = existsSync(".env") ? readFileSync(".env", "utf8") : "";
if (/^\s*KUNCI_AGEN\s*=\s*\S/m.test(isi)) {
  console.error("KUNCI_AGEN sudah ada di .env. Tidak ada yang diubah.");
  process.exit(1);
}
const kunci = generatePrivateKey();
appendFileSync(".env", `${isi && !isi.endsWith("\n") ? "\n" : ""}KUNCI_AGEN=${kunci}\n`, { mode: 0o600 });
console.log("Dompet agen dibuat dan disimpan di .env.");
console.log(`Alamat: ${privateKeyToAccount(kunci).address}`);
console.log("Isi alamat ini dengan USDC Base Sepolia dari https://faucet.circle.com");
