import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

// Membuat dompet khusus testnet dan menyimpan kuncinya di .env. Kuncinya tidak pernah ditampilkan.
const isi = existsSync(".env") ? readFileSync(".env", "utf8") : "";
if (/^\s*AGENT_KEY\s*=\s*\S/m.test(isi)) {
  console.error("AGENT_KEY is already in .env. Nothing was changed.");
  process.exit(1);
}
const kunci = generatePrivateKey();
appendFileSync(".env", `${isi && !isi.endsWith("\n") ? "\n" : ""}AGENT_KEY=${kunci}\n`, { mode: 0o600 });
console.log("Agent wallet created and saved in .env.");
console.log(`Address: ${privateKeyToAccount(kunci).address}`);
console.log("Send Base Sepolia USDC to this address from https://faucet.circle.com");
