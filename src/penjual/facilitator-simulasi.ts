import { randomBytes } from "node:crypto";
import type { FacilitatorClient } from "@x402/core/server";
import { verifyTypedData, type Hex } from "viem";

const TIPE = {
  TransferWithAuthorization: [
    { name: "from", type: "address" },
    { name: "to", type: "address" },
    { name: "value", type: "uint256" },
    { name: "validAfter", type: "uint256" },
    { name: "validBefore", type: "uint256" },
    { name: "nonce", type: "bytes32" },
  ],
} as const;

interface IsiPembayaran {
  authorization: {
    from: Hex;
    to: Hex;
    value: string;
    validAfter: string;
    validBefore: string;
    nonce: Hex;
  };
  signature: Hex;
}

export interface Tagihan {
  dari: string;
  jumlah: bigint;
  transaksi: string;
}

/**
 * Pengganti facilitator untuk uji lokal. Tanda tangan diperiksa sungguhan, tetapi TIDAK ada uang
 * atau transaksi blockchain, dan saldo pembeli tidak diperiksa.
 */
export class FacilitatorSimulasi implements FacilitatorClient {
  readonly tagihan: Tagihan[] = [];
  /** Untuk pengujian: penagihan gagal walaupun tanda tangannya sah. */
  gagalkanTagihan = false;
  readonly #nonceTerpakai = new Set<string>();
  readonly #jaringan: `eip155:${number}`;

  constructor(jaringan: `eip155:${number}`) {
    this.#jaringan = jaringan;
  }

  getSupported: FacilitatorClient["getSupported"] = async () => ({
    kinds: [{ x402Version: 2, scheme: "exact", network: this.#jaringan }],
    extensions: [],
    signers: {},
  });

  verify: FacilitatorClient["verify"] = async (pembayaran, syarat) => {
    const { authorization: a, signature } = pembayaran.payload as unknown as IsiPembayaran;
    const tolak = (invalidReason: string) => ({ isValid: false, invalidReason, payer: a.from });
    const kini = BigInt(Math.floor(Date.now() / 1000));

    if (syarat.network !== this.#jaringan) return tolak("jaringan_salah");
    if (a.to.toLowerCase() !== syarat.payTo.toLowerCase()) return tolak("penerima_salah");
    if (BigInt(a.value) !== BigInt(syarat.amount)) return tolak("jumlah_salah");
    if (kini < BigInt(a.validAfter) || kini >= BigInt(a.validBefore)) return tolak("kedaluwarsa");
    if (this.#nonceTerpakai.has(a.nonce)) return tolak("sudah_dipakai");

    const sah = await verifyTypedData({
      address: a.from,
      domain: {
        name: String(syarat.extra?.name),
        version: String(syarat.extra?.version),
        chainId: Number(this.#jaringan.split(":")[1]),
        verifyingContract: syarat.asset as Hex,
      },
      types: TIPE,
      primaryType: "TransferWithAuthorization",
      message: {
        from: a.from,
        to: a.to,
        value: BigInt(a.value),
        validAfter: BigInt(a.validAfter),
        validBefore: BigInt(a.validBefore),
        nonce: a.nonce,
      },
      signature,
    });
    return sah ? { isValid: true, payer: a.from } : tolak("tanda_tangan_salah");
  };

  settle: FacilitatorClient["settle"] = async (pembayaran, syarat) => {
    const { authorization: a } = pembayaran.payload as unknown as IsiPembayaran;
    const cek = await this.verify(pembayaran, syarat);
    if (this.gagalkanTagihan || !cek.isValid || this.#nonceTerpakai.has(a.nonce)) {
      const errorReason = cek.invalidReason ?? "tagihan_gagal";
      return { success: false, errorReason, transaction: "", network: this.#jaringan };
    }
    this.#nonceTerpakai.add(a.nonce);
    const transaksi = `simulasi-${randomBytes(6).toString("hex")}`;
    this.tagihan.push({ dari: a.from, jumlah: BigInt(a.value), transaksi });
    return { success: true, transaction: transaksi, network: this.#jaringan, payer: a.from };
  };
}
